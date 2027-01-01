// ========================================================
// 1. IMPORT MODULES
// ========================================================

const { DatabaseSync } = require('node:sqlite');

const fs = require('node:fs');

const path = require('node:path');


// ========================================================
// 2. CREATE DATABASE FOLDER
// ========================================================

const databaseFolder = path.join(
    __dirname,
    '..',
    'database'
);

fs.mkdirSync(databaseFolder, {

    recursive: true
});


// ========================================================
// 3. CONNECT TO SQLITE DATABASE
// ========================================================

const db = new DatabaseSync(
    path.join(databaseFolder, 'chat.db')
);

console.log('SQLite database connected');


// Enable foreign key constraints
db.exec('PRAGMA foreign_keys = ON');


// ========================================================
// 4. USERS TABLE
// ========================================================

db.exec(`
    CREATE TABLE IF NOT EXISTS users (

        id INTEGER PRIMARY KEY AUTOINCREMENT,

        username TEXT NOT NULL UNIQUE COLLATE NOCASE,

        password_hash TEXT NOT NULL,

        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
`);

console.log('Users table ready');


// ========================================================
// 5. PRIVATE MESSAGES TABLE
// ========================================================

db.exec(`
    CREATE TABLE IF NOT EXISTS private_messages (

        id INTEGER PRIMARY KEY AUTOINCREMENT,

        sender_id INTEGER NOT NULL,

        receiver_id INTEGER NOT NULL,

        message TEXT NOT NULL,

        created_at INTEGER NOT NULL,

        FOREIGN KEY (sender_id)
        REFERENCES users(id),

        FOREIGN KEY (receiver_id)
        REFERENCES users(id),

        CHECK (sender_id != receiver_id)
    )
`);

console.log('Private messages table ready');


// ========================================================
// 6. GROUPS TABLE
// ========================================================

db.exec(`
    CREATE TABLE IF NOT EXISTS chat_groups (

        id INTEGER PRIMARY KEY AUTOINCREMENT,

        group_name TEXT NOT NULL,

        created_by INTEGER NOT NULL,

        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,

        FOREIGN KEY (created_by)
        REFERENCES users(id),

        CHECK (
            length(trim(group_name))
            BETWEEN 1 AND 60
        )
    )
`);

console.log('Groups table ready');


// ========================================================
// 7. GROUP MEMBERS TABLE
// ========================================================

db.exec(`
    CREATE TABLE IF NOT EXISTS group_members (

        group_id INTEGER NOT NULL,

        user_id INTEGER NOT NULL,

        role TEXT NOT NULL DEFAULT 'member',

        joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,

        PRIMARY KEY (group_id, user_id),

        FOREIGN KEY (group_id)
        REFERENCES chat_groups(id)
        ON DELETE CASCADE,

        FOREIGN KEY (user_id)
        REFERENCES users(id),

        CHECK (role IN ('admin', 'member'))
    )
`);

console.log('Group members table ready');


// ========================================================
// 8. GROUP MESSAGES TABLE
// ========================================================

db.exec(`
    CREATE TABLE IF NOT EXISTS group_messages (

        id INTEGER PRIMARY KEY AUTOINCREMENT,

        group_id INTEGER NOT NULL,

        sender_id INTEGER NOT NULL,

        message TEXT NOT NULL,

        created_at INTEGER NOT NULL,

        FOREIGN KEY (group_id)
        REFERENCES chat_groups(id)
        ON DELETE CASCADE,

        FOREIGN KEY (sender_id)
        REFERENCES users(id),

        CHECK (
            length(trim(message))
            BETWEEN 1 AND 1000
        )
    )
`);

console.log('Group messages table ready');


// ========================================================
// 9. DATABASE INDEXES
// ========================================================

// Improve private conversation queries

db.exec(`
    CREATE INDEX IF NOT EXISTS idx_private_messages

    ON private_messages (
        sender_id,
        receiver_id,
        id
    )
`);


// Improve group message queries

db.exec(`
    CREATE INDEX IF NOT EXISTS idx_group_messages

    ON group_messages (
        group_id,
        id
    )
`);


// Improve group membership queries

db.exec(`
    CREATE INDEX IF NOT EXISTS idx_group_members

    ON group_members (
        user_id,
        group_id
    )
`);

console.log('Database indexes ready');


// ========================================================
// 10. EXPORT DATABASE CONNECTION
// ========================================================

module.exports = db;