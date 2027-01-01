// Hosted entry point. The original server.js remains available for local SQLite.
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const session = require('express-session');
const Store = require('connect-pg-simple')(session);
const { rateLimit } = require('express-rate-limit');
const { Pool } = require('pg');
const argon = require('argon2');
const { DATABASE_URL, SESSION_SECRET, PORT = 3000, NODE_ENV } = process.env;
const production = NODE_ENV === 'production';
if (!DATABASE_URL || !SESSION_SECRET || SESSION_SECRET.length < 32)
    throw Error('Set DATABASE_URL and a long random SESSION_SECRET in the hosting dashboard.');

const pool = new Pool({ connectionString: DATABASE_URL, max: 5, connectionTimeoutMillis: 15000 });
pool.on('error', e => console.error('Database connection error', e.code));
const rows = async (sql, params) => (await pool.query(sql, params)).rows;
const root = path.resolve(__dirname, '..');
const app = express();
if (production) app.set('trust proxy', 1);
const http = require('node:http').createServer(app);
const io = require('socket.io')(http, {
    maxHttpBufferSize: 32768,
    allowRequest(req, done) {
        const origin = req.headers.origin;
        done(null, !origin || origin === (production ? 'https://' : 'http://') + req.headers.host);
    }
});

// Keep health checks independent of the database so idle compute can suspend.
app.get('/health', (req, res) => res.send('ok'));
app.use(express.json({ limit: '10kb' }));
const sessions = session({
    store: new Store({ pool, pruneSessionInterval: false }),
    secret: SESSION_SECRET, resave: false, saveUninitialized: false,
    cookie: { secure: production, httpOnly: true, sameSite: 'lax', maxAge: 86400000 }
});
app.use(sessions);
io.engine.use((req, res, next) => req._query.sid ? next() : sessions(req, res, next));

// Protect the chat page even when it is stored inside public/.
const index = fs.existsSync(path.join(root, 'index.html')) ? 'index.html' : 'public/index.html';
app.get(['/', '/index.html'], (req, res) => {
    if (!req.session.user) return res.redirect('/login');
    res.set('Cache-Control', 'no-store').sendFile(path.join(root, index));
});
for (const page of ['login','register']) {
    app.get('/' + page, (req, res) => req.session.user
        ? res.redirect('/') : res.sendFile(path.join(root, page + '.html')));
}
app.use(express.static(path.join(root,'public'), { index: false }));

// Account routes. Never accept a sender ID from the browser.
app.use('/api', (req,res,next) => {
    const origin = req.get('origin');
    if (origin && origin !== req.protocol + '://' + req.get('host'))
        return res.status(403).json({ message: 'Invalid origin' });
    next();
});
app.use(['/api/login','/api/register'], rateLimit({
    windowMs: 600000, limit: 30, message: { message: 'Please wait before trying again.' }
}));
app.post(['/api/register','/api/login'], async (req,res) => {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || !/^[A-Za-z0-9_]{3,30}$/.test(username.trim()) ||
        typeof password !== 'string' || password.length < 12 || password.length > 128)
        return res.status(400).json({ message: 'Use 3–30 letters, digits or underscores and a 12–128 character password.' });
    if (req.path === '/api/register') {
        const hash = await argon.hash(password, { type: argon.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
        const created = await rows('INSERT INTO users(username,password_hash) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id',[username.trim(),hash]);
        if (!created.length) return res.status(409).json({message:'Username taken'});
        refreshUsers();
        return res.status(201).json({message:'Registration successful'});
    }
    const [user] = await rows('SELECT * FROM users WHERE lower(username)=lower($1)',[username.trim()]);
    if (!user || !await argon.verify(user.password_hash,password))
        return res.status(401).json({message:'Invalid username or password'});
    const old = req.sessionID;
    await new Promise((ok,fail) => req.session.regenerate(e => e ? fail(e) : ok()));
    io.in('session:'+old).disconnectSockets(true);
    req.session.user = {id:user.id,username:user.username};
    await new Promise((ok,fail) => req.session.save(e => e ? fail(e) : ok()));
    res.json({message:'Login successful'});
});
app.post('/api/logout', (req,res,next) => {
    const sid = req.sessionID;
    req.session.destroy(e => {
        if (e) return next(e);
        io.in('session:'+sid).disconnectSockets(true);
        res.clearCookie('connect.sid').json({message:'Logged out'});
    });
});
app.use((e,req,res,next) => {
    console.error('Request failed',e.code || e.name);
    if (!res.headersSent) res.status(500).json({message:'Request failed. Try again.'});
});

// The free service runs one instance. Presence is per connection, data is in Postgres.
const personal = id => 'user:'+id;
const valid = n => Number.isSafeInteger(n) && n > 0 && n <= 2147483647;
const members = id => rows('SELECT u.id,u.username,m.role FROM group_members m JOIN users u ON u.id=m.user_id WHERE m.group_id=$1',[id]);
let revision = 0;
async function refreshUsers() {
    const version = ++revision;
    try {
        const list = await rows('SELECT id,username FROM users ORDER BY lower(username)');
        if (version !== revision) return;
        for (const u of list) u.online = io.sockets.adapter.rooms.has(personal(u.id));
        io.to('authenticated').emit('usersList',list);
    } catch (e) { console.error('User list',e.code); }
}
async function refreshGroups(id) {
    try {
        const list = await rows(`SELECT g.*,m.role,
            (SELECT count(*)::int FROM group_members WHERE group_id=g.id) member_count
            FROM chat_groups g JOIN group_members m ON m.group_id=g.id
            WHERE m.user_id=$1 ORDER BY g.id DESC`,[id]);
        io.to(personal(id)).emit('groupsList',list);
    } catch (e) { console.error('Group list',e.code); }
}
io.use((s,next) => next(s.request.session?.user ? undefined : Error('Unauthorized')));
io.on('connection', s => {
    const user = s.request.session.user;
    const id = user.id;
    s.join([personal(id),'authenticated','session:'+s.request.sessionID]);
    s.emit('currentUser',user);
    refreshUsers();
    refreshGroups(id);
    const timeout = setTimeout(() => s.disconnect(true),
        Math.max(0, new Date(s.request.session.cookie.expires).getTime()-Date.now()));
    s.on('disconnect', () => { clearTimeout(timeout); refreshUsers(); });
    s.use((packet,next) => s.request.session.reload(err => {
        if (err || s.request.session?.user?.id !== id) return s.disconnect(true);
        next();
    }));

    // Match the existing client's history events and acknowledgement callbacks.
    function on(event, task) {
        s.on(event, async (data,ack) => {
            try {
                const result = await task(data);
                if (typeof ack === 'function') ack({success:true,...result});
            } catch (e) {
                const error = e.publicMessage || 'Request failed. Please try again.';
                if (!e.publicMessage) console.error(event,e.code || e.name);
                if (typeof ack === 'function') ack({success:false,error});
                else s.emit('messageError',error);
            }
        });
    }
    function check(condition,message) {
        if (!condition) throw Object.assign(Error(message),{publicMessage:message});
    }
    function text(value,max=1000) {
        check(typeof value === 'string' && value.trim() && value.length <= max,'Invalid text');
        return value.trim();
    }
    on('loadPrivateChat',async other => {
        check(valid(other) && other !== id,'Invalid contact');
        const list = await rows(`SELECT * FROM private_messages WHERE
          (sender_id=$1 AND receiver_id=$2) OR (sender_id=$2 AND receiver_id=$1)
          ORDER BY id DESC LIMIT 50`,[id,other]);
        s.emit('chatHistory',{userId:other,messages:list.reverse().map(m=>({...m,created_at:Number(m.created_at)}))});
    });
    on('privateMessage',async ({receiverId:other,message}) => {
        check(valid(other) && other !== id,'Invalid contact');
        const [m] = await rows(`INSERT INTO private_messages(sender_id,receiver_id,message,created_at)
            VALUES ($1,$2,$3,$4) RETURNING *`,[id,other,text(message),Date.now()]);
        io.to([personal(id),personal(other)]).emit('privateMessage',{...m,created_at:Number(m.created_at)});
    });
    on('createGroup',async ({groupName,members:input}) => {
        check(Array.isArray(input) && input.length <= 100 && input.every(valid),'Invalid members');
        const ids = [...new Set([id,...input])];
        check(ids.length > 1,'Select another member');
        // One SQL statement makes group creation and membership atomic.
        const [result] = await rows(`WITH g AS (
          INSERT INTO chat_groups(group_name,created_by) VALUES ($1,$2) RETURNING id
        ) INSERT INTO group_members(group_id,user_id,role)
          SELECT g.id,uid,CASE WHEN uid=$2 THEN 'admin' ELSE 'member' END
          FROM g CROSS JOIN unnest($3::int[]) AS t(uid) RETURNING group_id`,[text(groupName,60),id,ids]);
        await refreshGroups(id);
        for (const n of ids) if (n !== id && io.sockets.adapter.rooms.has(personal(n))) refreshGroups(n);
        return {groupId:result.group_id};
    });
    async function authorize(groupId) {
        check(valid(groupId),'Invalid group');
        const list = await members(groupId);
        check(list.some(u=>u.id===id),'Membership required');
        return list;
    }
    on('loadGroupChat',async groupId => {
        const list = await authorize(groupId);
        const history = await rows(`SELECT m.*,u.username AS sender_name FROM group_messages m
          JOIN users u ON m.sender_id=u.id WHERE m.group_id=$1 ORDER BY m.id DESC LIMIT 50`,[groupId]);
        s.emit('groupChatHistory',{groupId,members:list,role:list.find(u=>u.id===id).role,
            messages:history.reverse().map(m=>({...m,created_at:Number(m.created_at)}))});
    });
    on('groupMessage',async ({groupId,message}) => {
        const list = await authorize(groupId);
        const [m] = await rows(`INSERT INTO group_messages(group_id,sender_id,message,created_at)
            VALUES ($1,$2,$3,$4) RETURNING *`,[groupId,id,text(message),Date.now()]);
        io.to(list.map(u=>personal(u.id))).emit('groupMessage',
            {...m,created_at:Number(m.created_at),sender_name:user.username});
    });
});
async function boot() {
    await pool.query(fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8'));
    http.listen(Number(PORT),'0.0.0.0',()=>console.log('Wassup ready on port '+PORT));
}
boot().catch(e=>{console.error('Database startup failed',e.code || e.name);process.exit(1);});
