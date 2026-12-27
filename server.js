const express = require('express');
const path = require('node:path');
const crypto = require('node:crypto');

const argon2 = require('argon2');
const session = require('express-session');

const app = express();

const http = require('http').createServer(app);

const io = require('socket.io')(http);

const db = require('./config/db');

const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json({ limit: '10kb' }));

app.use(express.static(
    path.join(__dirname, 'public')
));

// Session configuration
const sessionMiddleware = session({

    secret: process.env.SESSION_SECRET ||
        crypto.randomBytes(32).toString('hex'),

    resave: false,

    saveUninitialized: false,

    cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: false,
        maxAge: 24 * 60 * 60 * 1000
    }
});

app.use(sessionMiddleware);

// Share sessions with Socket.IO
io.engine.use(sessionMiddleware);

// PAGE ROUTES

app.get('/', (req, res) => {

    if (!req.session.user) {
        return res.redirect('/login');
    }

    res.set('Cache-Control', 'no-store');

    res.sendFile(
        path.join(__dirname, 'index.html')
    );
});

app.get('/login', (req, res) => {

    if (req.session.user) {
        return res.redirect('/');
    }

    res.sendFile(
        path.join(__dirname, 'login.html')
    );
});

app.get('/register', (req, res) => {

    if (req.session.user) {
        return res.redirect('/');
    }

    res.sendFile(
        path.join(__dirname, 'register.html')
    );
});

// DATABASE QUERIES

const findUser = db.prepare(`
    SELECT * FROM users
    WHERE username = ?
`);

const createUser = db.prepare(`
    INSERT INTO users (username, password_hash)
    VALUES (?, ?)
`);

// REGISTER API

app.post('/api/register', async (req, res) => {

    try {

        const username = req.body?.username?.trim?.();

        const password = req.body?.password;

        if (
            typeof username !== 'string' ||
            !/^[a-zA-Z0-9_]{3,30}$/.test(username)
        ) {
            return res.status(400).json({

                message:
                    'Username must contain 3–30 letters, numbers or underscores'
            });
        }

        if (
            typeof password !== 'string' ||
            password.length < 12 ||
            password.length > 128
        ) {

            return res.status(400).json({
                message:
                    'Password must contain 12–128 characters'
            });
        }

        const existingUser = findUser.get(username);

        if (existingUser) {

            return res.status(409).json({
                message: 'Username already exists'
            });
        }

        // Hash password
        const hashedPassword = await argon2.hash(
            password,
            {
                type: argon2.argon2id
            }
        );

        // Store user
        createUser.run(username, hashedPassword);

        res.status(201).json({
            message: 'Registration successful'
        });

    } catch (error) {

        if (error.errcode === 2067) {

            return res.status(409).json({
                message: 'Username already exists'
            });
        }

        console.error(error.name);

        res.status(500).json({
            message: 'Registration failed'
        });
    }
});

// LOGIN API

app.post('/api/login', async (req, res) => {

    try {

        const username = req.body?.username?.trim?.();

        const password = req.body?.password;

        if (
            typeof username !== 'string' ||
            typeof password !== 'string' ||
            username.length > 30 ||
            password.length > 128
        ) {

            return res.status(400).json({
                message: 'Invalid input'
            });
        }

        const user = findUser.get(username);

        if (!user) {

            return res.status(401).json({
                message: 'Invalid username or password'
            });
        }

        // Verify password
        const validPassword = await argon2.verify(
            user.password_hash,
            password
        );

        if (!validPassword) {

            return res.status(401).json({
                message: 'Invalid username or password'
            });
        }

        // Create a fresh session
        req.session.regenerate((error) => {

            if (error) {
                return res.status(500).json({
                    message: 'Session creation failed'
                });
            }

            req.session.user = {
                id: user.id,
                username: user.username
            };

            req.session.save((error) => {

                if (error) {
                    return res.status(500).json({
                        message: 'Login failed'
                    });
                }

                res.json({
                    message: 'Login successful'
                });
            });
        });

    } catch (error) {

        console.error(error.name);

        res.status(500).json({
            message: 'Login failed'
        });
    }
});

// -------------------------
// LOGOUT API
// -------------------------

app.post('/api/logout', (req, res) => {

    const sessionId = req.sessionID;

    req.session.destroy((error) => {

        if (error) {

            return res.status(500).json({
                message: 'Logout failed'
            });
        }

        io.in(sessionId).disconnectSockets(true);

        res.clearCookie('connect.sid');

        res.json({
            message: 'Logout successful'
        });
    });
});

// CHAT DATABASE QUERIES
const insertMessage = db.prepare(`
    INSERT INTO messages
    (username, message, created_at)
    VALUES (?, ?, ?)
`);

const getMessages = db.prepare(`
    SELECT
        id,
        username AS user,
        message,
        created_at
    FROM messages
    ORDER BY id DESC
    LIMIT 50
`);

// SOCKET AUTHENTICATION

io.use((socket, next) => {

    const user = socket.request.session?.user;

    if (!user) {
        return next(new Error('Unauthorized'));
    }

    next();
});

// SOCKET.IO CHAT

io.on('connection', (socket) => {

    const currentUser = socket.request.session.user;

    const username = currentUser.username;

    const sessionId = socket.request.session.id;

    socket.join(sessionId);

    console.log(username + ' connected');

    // Send logged-in user details
    socket.emit('currentUser', currentUser);

    // Load previous messages
    try {

        const messages = getMessages.all();

        socket.emit(
            'previousMessages',
            messages.reverse()
        );

    } catch (error) {

        socket.emit(
            'messageError',
            'Could not load chat history'
        );
    }

    // Disconnect expired sessions
    const expiresAt = new Date(
        socket.request.session.cookie.expires
    ).getTime();

    const expiryTimer = setTimeout(() => {

        socket.disconnect(true);

    }, Math.max(0, expiresAt - Date.now()));

    // Receive messages
    socket.on('message', (data) => {

        try {

            if (typeof data?.message !== 'string') {
                return;
            }

            const message = data.message.trim();

            if (!message || message.length > 1000) {
                return;
            }

            const timestamp = Date.now();

            const result = insertMessage.run(
                username,
                message,
                timestamp
            );

            const newMessage = {
                id: result.lastInsertRowid,
                user: username,
                message,
                created_at: timestamp
            };

            io.emit('message', newMessage);

        } catch (error) {

            console.error(error.name);

            socket.emit(
                'messageError',
                'Message could not be saved'
            );
        }
    });

    socket.on('disconnect', () => {

        clearTimeout(expiryTimer);

        console.log(username + ' disconnected');
    });
});

// Start server
http.listen(PORT, () => {

    console.log(
        `Server running on http://localhost:${PORT}`
    );
});