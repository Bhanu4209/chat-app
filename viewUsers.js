const db = require('./config/db');

const users = db.prepare(`
    SELECT
        id,
        username,
        created_at
    FROM users
`).all();

console.table(users);

db.close();