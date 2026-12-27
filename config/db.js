const {DatabaseSync} = require('node:sqlite');// Import the synchronous SQLite class from Node build in node:sqlite module
const path  = require('node:path');// Import the path module from Node.js for handling file paths
const fs = require('node:fs');// Import the file system module from Node.js for file operations

//create database folder (5 - 15 lines)
const databaseFolder = path.join(
    __dirname,
    '..',
    'database'
);


fs.mkdirSync(databaseFolder, { 
    recursive: true
});

//create or open the database
const db = new DatabaseSync(
    path.join(databaseFolder, 'chat.db')
);

console.log('SQLite database connected');

// Users table
db.exec(`
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
`);

//create message table 
db.exec(`
    CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at INTEGER NOT NULL
    )
`);

console.log('Messages table created');
//export database connection
module.exports = db;