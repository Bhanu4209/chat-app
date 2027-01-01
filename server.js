// ========================================================
// 1. IMPORT REQUIRED MODULES
// ========================================================

// Express for creating routes and APIs
const express = require('express');

// Path for handling file locations
const path = require('node:path');

// Crypto for generating random session secrets
const crypto = require('node:crypto');

// Argon2 for password hashing
const argon2 = require('argon2');

// Express-session for maintaining login sessions
const session = require('express-session');

// Import SQLite database connection
const db = require('./config/db');


// ========================================================
// 2. CREATE SERVER
// ========================================================

// Create Express application
const app = express();

// Create HTTP server
const http = require('node:http').createServer(app);

// Connect Socket.IO with HTTP server
const io = require('socket.io')(http);

// Server port
const PORT = process.env.PORT || 3000;


// ========================================================
// 3. EXPRESS MIDDLEWARE
// ========================================================

// Read JSON data sent from frontend
app.use(express.json({ limit: '10kb' }));

// Serve CSS, JavaScript and images
app.use(express.static(
    path.join(__dirname, 'public')
));


// ========================================================
// 4. SESSION CONFIGURATION
// ========================================================

// Create session middleware

const sessionMiddleware = session({

    // Use environment secret or generate a temporary one
    secret: process.env.SESSION_SECRET ||
        crypto.randomBytes(32).toString('hex'),

    // Avoid unnecessarily saving unchanged sessions
    resave: false,

    // Avoid creating empty sessions
    saveUninitialized: false,

    cookie: {

        // Prevent JavaScript from reading session cookies
        httpOnly: true,

        sameSite: 'lax',

        // Use false for localhost development
        secure: false,

        // Session lifetime of 24 hours
        maxAge: 24 * 60 * 60 * 1000
    }
});

// Apply session middleware to Express
app.use(sessionMiddleware);

// Share session with Socket.IO
io.engine.use(sessionMiddleware);


// ========================================================
// 5. AUTHENTICATION MIDDLEWARE
// ========================================================

// Protect pages that require authentication

function requireLogin(req, res, next) {

    // Redirect unauthenticated users to login page
    if (!req.session.user) {

        return res.redirect('/login');
    }

    // Continue to the requested page
    next();
}


// ========================================================
// 6. PAGE ROUTES
// ========================================================

// ---------------- CHAT PAGE ----------------

app.get('/', requireLogin, (req, res) => {

    // Prevent browser caching of private page
    res.set('Cache-Control', 'no-store');

    res.sendFile(
        path.join(__dirname, 'index.html')
    );
});


// ---------------- LOGIN PAGE ----------------

app.get('/login', (req, res) => {

    // Redirect logged-in users to chat
    if (req.session.user) {

        return res.redirect('/');
    }

    res.sendFile(
        path.join(__dirname, 'login.html')
    );
});


// ---------------- REGISTER PAGE ----------------

app.get('/register', (req, res) => {

    if (req.session.user) {

        return res.redirect('/');
    }

    res.sendFile(
        path.join(__dirname, 'register.html')
    );
});


// ========================================================
// 7. USER DATABASE QUERIES
// ========================================================

// Find a user using their username

const findUser = db.prepare(`
    SELECT id, username, password_hash
    FROM users
    WHERE username = ?
`);


// Create a new user

const createUser = db.prepare(`
    INSERT INTO users (
        username,
        password_hash
    )
    VALUES (?, ?)
`);


// Get all registered users for sidebar

const getAllUsers = db.prepare(`
    SELECT id, username
    FROM users
    ORDER BY username ASC
`);


// Find a user using their ID

const getUserById = db.prepare(`
    SELECT id, username
    FROM users
    WHERE id = ?
`);


// ========================================================
// 8. PRIVATE MESSAGE DATABASE QUERIES
// ========================================================

// Save private messages in SQLite

const savePrivateMessage = db.prepare(`
    INSERT INTO private_messages (
        sender_id,
        receiver_id,
        message,
        created_at
    )
    VALUES (?, ?, ?, ?)
`);


// Get previous messages between two users

const getPrivateMessages = db.prepare(`
    SELECT
        id,
        sender_id,
        receiver_id,
        message,
        created_at

    FROM private_messages

    WHERE
        (sender_id = ? AND receiver_id = ?)

    OR

        (sender_id = ? AND receiver_id = ?)

    ORDER BY id DESC

    LIMIT 50
`);


// ========================================================
// 9. GROUP DATABASE QUERIES
// ========================================================

// Create a new group

const createGroupQuery = db.prepare(`
    INSERT INTO chat_groups (
        group_name,
        created_by
    )
    VALUES (?, ?)
`);


// Add a user into a group

const addGroupMemberQuery = db.prepare(`
    INSERT INTO group_members (
        group_id,
        user_id,
        role
    )
    VALUES (?, ?, ?)
`);


// Get all groups belonging to a particular user

const getUserGroups = db.prepare(`
    SELECT

        chat_groups.id,

        chat_groups.group_name,

        chat_groups.created_by,

        group_members.role,

        (
            SELECT COUNT(*)
            FROM group_members AS members
            WHERE members.group_id = chat_groups.id
        ) AS member_count

    FROM chat_groups

    JOIN group_members

    ON chat_groups.id = group_members.group_id

    WHERE group_members.user_id = ?

    ORDER BY chat_groups.id DESC
`);


// Check whether a user belongs to a group

const checkGroupMember = db.prepare(`
    SELECT role
    FROM group_members

    WHERE group_id = ?

    AND user_id = ?
`);


// Get all members belonging to a group

const getGroupMembers = db.prepare(`
    SELECT

        users.id,

        users.username,

        group_members.role

    FROM group_members

    JOIN users

    ON group_members.user_id = users.id

    WHERE group_members.group_id = ?

    ORDER BY users.username ASC
`);


// Save a group message

const saveGroupMessage = db.prepare(`
    INSERT INTO group_messages (

        group_id,
        sender_id,
        message,
        created_at

    )

    VALUES (?, ?, ?, ?)
`);


// Get previous messages of a group
// JOIN is used to retrieve sender usernames

const getGroupMessages = db.prepare(`
    SELECT

        group_messages.id,

        group_messages.group_id,

        group_messages.sender_id,

        group_messages.message,

        group_messages.created_at,

        users.username AS sender_name

    FROM group_messages

    JOIN users

    ON group_messages.sender_id = users.id

    WHERE group_messages.group_id = ?

    ORDER BY group_messages.id DESC

    LIMIT 50
`);


// ========================================================
// 10. ONLINE USERS MANAGEMENT
// ========================================================

// Stores online users and their socket connections
// One account can have multiple browser tabs

const onlineUsers = new Map();


// Update registered users in the sidebar

function updateUsersList() {

    try {

        // Fetch registered users
        const users = getAllUsers.all();

        // Add online/offline status
        const userList = users.map((user) => {

            return {

                id: user.id,

                username: user.username,

                online: onlineUsers.has(user.id)
            };
        });

        // Send updated user list to logged-in users
        io.to('authenticated').emit(
            'usersList',
            userList
        );

    } catch (error) {

        console.error(
            'Unable to update users list:',
            error.message
        );
    }
}


// ========================================================
// 11. GROUP LIST MANAGEMENT
// ========================================================

// Update groups belonging to a particular user

function updateGroupsList(userId) {

    try {

        // Get user's groups from database
        const groups = getUserGroups.all(userId);

        // Send group list to this user's connected devices
        io.to(`user_${userId}`).emit(
            'groupsList',
            groups
        );

    } catch (error) {

        console.error(
            'Unable to update group list:',
            error.message
        );
    }
}


// ========================================================
// 12. USER REGISTRATION API
// ========================================================

app.post('/api/register', async (req, res) => {

    try {

        // Read username and password from frontend

        const username =
            typeof req.body?.username === 'string'
                ? req.body.username.trim()
                : '';

        const password = req.body?.password;


        // Validate username

        if (!/^[a-zA-Z0-9_]{3,30}$/.test(username)) {

            return res.status(400).json({

                message:
                    'Username must contain 3–30 letters, numbers or underscores'
            });
        }


        // Validate password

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


        // Check whether username already exists

        const existingUser = findUser.get(username);

        if (existingUser) {

            return res.status(409).json({

                message: 'Username already exists'
            });
        }


        // Hash password using Argon2

        const hashedPassword = await argon2.hash(
            password,
            {
                type: argon2.argon2id
            }
        );


        // Save new user in SQLite

        createUser.run(
            username,
            hashedPassword
        );


        // Update registered users sidebar

        updateUsersList();


        // Send success response

        return res.status(201).json({

            message: 'Registration successful'
        });

    } catch (error) {

        // Handle duplicate username constraint

        if (error.errcode === 2067) {

            return res.status(409).json({

                message: 'Username already exists'
            });
        }

        console.error(
            'Registration error:',
            error.name
        );

        return res.status(500).json({

            message: 'Registration failed'
        });
    }
});


// ========================================================
// 13. USER LOGIN API
// ========================================================

app.post('/api/login', async (req, res) => {

    try {

        // Read username and password

        const username =
            typeof req.body?.username === 'string'
                ? req.body.username.trim()
                : '';

        const password = req.body?.password;


        // Validate input

        if (
            !username ||
            typeof password !== 'string' ||
            !password ||
            username.length > 30 ||
            password.length > 128
        ) {

            return res.status(400).json({

                message: 'Invalid input'
            });
        }


        // Find user in database

        const user = findUser.get(username);


        // Check whether account exists

        if (!user) {

            return res.status(401).json({

                message: 'Invalid username or password'
            });
        }


        // Compare entered password with stored hash

        const validPassword = await argon2.verify(
            user.password_hash,
            password
        );


        // Incorrect password

        if (!validPassword) {

            return res.status(401).json({

                message: 'Invalid username or password'
            });
        }


        // Remember previous session

        const previousSessionId = req.sessionID;


        // Create a fresh login session

        req.session.regenerate((error) => {

            if (error) {

                return res.status(500).json({

                    message: 'Session creation failed'
                });
            }


            // Disconnect previous session sockets

            io.in(previousSessionId)
                .disconnectSockets(true);


            // Store user ID and username in session

            req.session.user = {

                id: user.id,

                username: user.username
            };


            // Save login session

            req.session.save((error) => {

                if (error) {

                    return res.status(500).json({

                        message: 'Login failed'
                    });
                }


                // Login completed successfully

                return res.json({

                    message: 'Login successful'
                });
            });
        });

    } catch (error) {

        console.error(
            'Login error:',
            error.name
        );

        return res.status(500).json({

            message: 'Login failed'
        });
    }
});


// ========================================================
// 14. LOGOUT API
// ========================================================

app.post('/api/logout', (req, res) => {

    // Save session ID before destroying it

    const sessionId = req.sessionID;


    // Destroy current session

    req.session.destroy((error) => {

        if (error) {

            return res.status(500).json({

                message: 'Logout failed'
            });
        }


        // Disconnect all sockets using this session

        io.in(sessionId).disconnectSockets(true);


        // Clear browser session cookie

        res.clearCookie('connect.sid');


        // Send logout confirmation

        return res.json({

            message: 'Logout successful'
        });
    });
});


// ========================================================
// 15. SOCKET.IO AUTHENTICATION MIDDLEWARE
// ========================================================

// Runs before accepting a Socket.IO connection

io.use((socket, next) => {

    try {

        // Get user details from login session

        const user = socket.request.session?.user;


        // Reject unauthorized connections

        if (
            !user ||
            !Number.isSafeInteger(user.id) ||
            !getUserById.get(user.id)
        ) {

            return next(
                new Error('Unauthorized')
            );
        }


        // Authentication successful

        next();

    } catch (error) {

        console.error(
            'Socket authentication error:',
            error.name
        );

        next(new Error('Unauthorized'));
    }
});


// ========================================================
// 16. SOCKET.IO CONNECTION
// ========================================================

io.on('connection', (socket) => {

    // Get logged-in user information

    const currentUser = socket.request.session.user;

    const userId = currentUser.id;

    const username = currentUser.username;

    const sessionId = socket.request.session.id;


    console.log(username + ' connected');


    // ====================================================
    // 16.1 JOIN SOCKET ROOMS
    // ====================================================

    // Personal room for private messages
    socket.join(`user_${userId}`);

    // Common room for registered users list
    socket.join('authenticated');

    // Session room for logout
    socket.join(sessionId);


    // ====================================================
    // 16.2 MARK USER ONLINE
    // ====================================================

    // Create connection Set if user is connecting
    // for the first time

    if (!onlineUsers.has(userId)) {

        onlineUsers.set(userId, new Set());
    }


    // Add this socket connection

    onlineUsers.get(userId).add(socket.id);


    // Send current user details to frontend

    socket.emit('currentUser', {

        id: userId,

        username: username
    });


    // Update registered users sidebar
    updateUsersList();


    // Update group sidebar
    updateGroupsList(userId);


    // ====================================================
    // 16.3 SESSION EXPIRATION
    // ====================================================

    // Get session expiry time

    const expiresAt = new Date(
        socket.request.session.cookie.expires
    ).getTime();


    // Disconnect socket when session expires

    const expiryTimer = setTimeout(() => {

        socket.disconnect(true);

    }, Math.max(0, expiresAt - Date.now()));


    // Verify session before processing incoming events

    socket.use((packet, next) => {

        socket.request.session.reload((error) => {

            if (
                error ||
                !socket.connected ||
                socket.request.session?.user?.id !== userId
            ) {

                socket.disconnect(true);

                return;
            }

            next();
        });
    });


    // ====================================================
    // 17. LOAD PRIVATE CHAT HISTORY
    // ====================================================

    socket.on('loadPrivateChat', (otherUserId) => {

        try {

            // Check whether selected user exists

            if (
                !Number.isSafeInteger(otherUserId) ||
                otherUserId === userId ||
                !getUserById.get(otherUserId)
            ) {

                return socket.emit(
                    'messageError',
                    'Invalid user selected'
                );
            }


            // Fetch messages between both users

            const messages = getPrivateMessages.all(

                userId,
                otherUserId,

                otherUserId,
                userId
            );


            // Send previous messages to requesting user

            socket.emit('chatHistory', {

                userId: otherUserId,

                messages: messages.reverse()
            });

        } catch (error) {

            console.error(
                'Private chat history error:',
                error.message
            );

            socket.emit(
                'messageError',
                'Could not load conversation'
            );
        }
    });


    // ====================================================
    // 18. SEND PRIVATE MESSAGES
    // ====================================================

    socket.on('privateMessage', (data, reply) => {

        // Verify acknowledgement callback

        if (typeof reply !== 'function') {

            return;
        }

        try {

            // Get receiver ID and message content

            const receiverId = data?.receiverId;

            const message = data?.message;


            // Validate receiver

            if (
                !Number.isSafeInteger(receiverId) ||
                receiverId === userId ||
                !getUserById.get(receiverId)
            ) {

                return reply({

                    success: false,

                    error: 'Invalid receiver'
                });
            }


            // Validate message

            if (
                typeof message !== 'string' ||
                !message.trim() ||
                message.length > 1000
            ) {

                return reply({

                    success: false,

                    error: 'Invalid message'
                });
            }


            // Current server time

            const timestamp = Date.now();


            // Store private message in SQLite

            const result = savePrivateMessage.run(

                userId,

                receiverId,

                message.trim(),

                timestamp
            );


            // Prepare message object

            const newMessage = {

                id: result.lastInsertRowid,

                sender_id: userId,

                receiver_id: receiverId,

                message: message.trim(),

                created_at: timestamp
            };


            // Send only to sender and receiver

            io.to(`user_${userId}`)
                .to(`user_${receiverId}`)
                .emit('privateMessage', newMessage);


            // Confirm message has been saved

            reply({

                success: true
            });

        } catch (error) {

            console.error(
                'Private message error:',
                error.message
            );

            reply({

                success: false,

                error: 'Message could not be saved'
            });
        }
    });


    // ====================================================
    // 19. CREATE NEW GROUP
    // ====================================================

    socket.on('createGroup', (data, reply) => {

        if (typeof reply !== 'function') {

            return;
        }


        // Get group information from frontend

        const groupName = data?.groupName;

        const members = data?.members;


        // Validate group name

        if (
            typeof groupName !== 'string' ||
            !groupName.trim() ||
            groupName.trim().length > 60
        ) {

            return reply({

                success: false,

                error: 'Enter a valid group name'
            });
        }


        // Check selected members

        if (
            !Array.isArray(members) ||
            members.length === 0 ||
            members.length > 100
        ) {

            return reply({

                success: false,

                error: 'Select between 1 and 100 members'
            });
        }


        // Remove duplicate members
        // Remove creator from selected members

        const uniqueMembers = [...new Set(members)]
            .filter(id => id !== userId);


        if (uniqueMembers.length === 0) {

            return reply({

                success: false,

                error: 'Select at least one other member'
            });
        }


        let groupId;

        let transactionStarted = false;


        try {

            // Validate all member IDs

            for (const memberId of uniqueMembers) {

                if (
                    !Number.isSafeInteger(memberId) ||
                    !getUserById.get(memberId)
                ) {

                    return reply({

                        success: false,

                        error: 'Invalid group member'
                    });
                }
            }


            // Start SQLite transaction

            db.exec('BEGIN');

            transactionStarted = true;


            // Create group

            const result = createGroupQuery.run(

                groupName.trim(),

                userId
            );


            // Get automatically generated group ID

            groupId = result.lastInsertRowid;


            // Make group creator an admin

            addGroupMemberQuery.run(

                groupId,

                userId,

                'admin'
            );


            // Add selected users as members

            for (const memberId of uniqueMembers) {

                addGroupMemberQuery.run(

                    groupId,

                    memberId,

                    'member'
                );
            }


            // Save all database changes together

            db.exec('COMMIT');

            transactionStarted = false;

        } catch (error) {

            // Undo incomplete group creation

            if (transactionStarted && db.isTransaction) {

                db.exec('ROLLBACK');
            }

            console.error(
                'Group creation error:',
                error.message
            );

            return reply({

                success: false,

                error: 'Unable to create group'
            });
        }


        // Update group creator's sidebar

        updateGroupsList(userId);


        // Update all selected members' sidebars

        for (const memberId of uniqueMembers) {

            updateGroupsList(memberId);
        }


        // Inform frontend about successful creation

        reply({

            success: true,

            groupId: groupId,

            message: 'Group created successfully'
        });
    });


    // ====================================================
    // 20. LOAD GROUP CHAT HISTORY
    // ====================================================

    socket.on('loadGroupChat', (groupId) => {

        try {

            // Validate group ID

            if (!Number.isSafeInteger(groupId)) {

                return socket.emit(
                    'messageError',
                    'Invalid group'
                );
            }


            // Check whether logged-in user belongs
            // to the selected group

            const membership = checkGroupMember.get(

                groupId,

                userId
            );


            // Prevent non-members from reading messages

            if (!membership) {

                return socket.emit(
                    'messageError',
                    'You are not a member of this group'
                );
            }


            // Fetch previous group messages

            const messages = getGroupMessages.all(
                groupId
            );


            // Fetch group members

            const members = getGroupMembers.all(
                groupId
            );


            // Send group history to requesting user

            socket.emit('groupChatHistory', {

                groupId: groupId,

                messages: messages.reverse(),

                members: members,

                role: membership.role
            });

        } catch (error) {

            console.error(
                'Group history error:',
                error.message
            );

            socket.emit(
                'messageError',
                'Unable to load group messages'
            );
        }
    });


    // ====================================================
    // 21. SEND GROUP MESSAGES
    // ====================================================

    socket.on('groupMessage', (data, reply) => {

        if (typeof reply !== 'function') {

            return;
        }

        try {

            // Get group ID and message

            const groupId = data?.groupId;

            const message = data?.message;


            // Validate group ID

            if (!Number.isSafeInteger(groupId)) {

                return reply({

                    success: false,

                    error: 'Invalid group'
                });
            }


            // Validate message content

            if (
                typeof message !== 'string' ||
                !message.trim() ||
                message.length > 1000
            ) {

                return reply({

                    success: false,

                    error: 'Invalid message'
                });
            }


            // Verify that sender belongs to the group

            const membership = checkGroupMember.get(

                groupId,

                userId
            );


            if (!membership) {

                return reply({

                    success: false,

                    error: 'You are not a group member'
                });
            }


            // Get current members from database

            const members = getGroupMembers.all(groupId);


            // Generate timestamp

            const timestamp = Date.now();


            // Save group message

            const result = saveGroupMessage.run(

                groupId,

                userId,

                message.trim(),

                timestamp
            );


            // Prepare group message object

            const newMessage = {

                id: result.lastInsertRowid,

                group_id: groupId,

                sender_id: userId,

                sender_name: username,

                message: message.trim(),

                created_at: timestamp
            };


            // Send message only to current group members
            // Each member receives it in their personal room

            for (const member of members) {

                io.to(`user_${member.id}`).emit(

                    'groupMessage',

                    newMessage
                );
            }


            // Confirm successful message storage

            reply({

                success: true
            });

        } catch (error) {

            console.error(
                'Group message error:',
                error.message
            );

            reply({

                success: false,

                error: 'Unable to send group message'
            });
        }
    });


    // ====================================================
    // 22. HANDLE USER DISCONNECTION
    // ====================================================

    socket.on('disconnect', () => {

        // Remove session expiration timer

        clearTimeout(expiryTimer);


        // Get user's active connections

        const connections = onlineUsers.get(userId);


        if (connections) {

            // Remove disconnected socket

            connections.delete(socket.id);


            // Mark user offline if all tabs are closed

            if (connections.size === 0) {

                onlineUsers.delete(userId);
            }
        }


        // Update sidebar for remaining users

        updateUsersList();


        console.log(username + ' disconnected');
    });
});


// ========================================================
// 23. START SERVER
// ========================================================

http.listen(PORT, () => {

    console.log('=================================');

    console.log('Wassup Chat Server Started');

    console.log(
        `Server running on http://localhost:${PORT}`
    );

    console.log('=================================');
});