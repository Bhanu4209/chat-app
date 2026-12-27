const socket = io();

let currentUser;

const textarea = document.querySelector('#message');

const messageArea = document.querySelector(
    '.message_area'
);

const sendBtn = document.querySelector('#sendBtn');

const logoutBtn = document.querySelector('#logoutBtn');

const usernameDisplay = document.querySelector(
    '#currentUser'
);

// Get logged-in user
socket.on('currentUser', (user) => {

    currentUser = user;

    usernameDisplay.textContent = user.username;
});

// Load previous messages
socket.on('previousMessages', (messages) => {

    messageArea.replaceChildren();

    messages.forEach((msg) => {

        const type =
            msg.user === currentUser.username
                ? 'outgoing'
                : 'incoming';

        appendMessage(msg, type);
    });

    textarea.disabled = false;
    sendBtn.disabled = false;

    scrollToBottom();

    textarea.focus();
});

// Send using Enter
textarea.addEventListener('keydown', (e) => {

    if (
        e.key === 'Enter' &&
        !e.shiftKey &&
        !e.isComposing
    ) {

        e.preventDefault();

        sendMessage();
    }
});

// Send using button
sendBtn.addEventListener('click', sendMessage);

// Send message
function sendMessage() {

    const text = textarea.value.trim();

    if (!text || textarea.disabled) return;

    socket.emit('message', {
        message: text
    });

    textarea.value = '';

    textarea.focus();
}

// Receive live messages
socket.on('message', (msg) => {

    const type =
        msg.user === currentUser.username
            ? 'outgoing'
            : 'incoming';

    appendMessage(msg, type);

    scrollToBottom();
});

// Display message
function appendMessage(msg, type) {

    const mainDiv = document.createElement('div');

    mainDiv.classList.add(type, 'message');

    const username = document.createElement('h4');

    username.textContent = msg.user;

    const text = document.createElement('p');

    text.textContent = msg.message;

    const time = document.createElement('small');

    time.textContent = new Date(
        msg.created_at
    ).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit'
    });

    mainDiv.appendChild(username);

    mainDiv.appendChild(text);

    mainDiv.appendChild(time);

    messageArea.appendChild(mainDiv);
}

// Scroll
function scrollToBottom() {

    messageArea.scrollTop = messageArea.scrollHeight;
}

// Logout
logoutBtn.addEventListener('click', async () => {

    try {

        const response = await fetch('/api/logout', {
            method: 'POST'
        });

        if (response.ok) {

            window.location.replace('/login');

        } else {

            alert('Logout failed');
        }

    } catch (error) {

        alert('Unable to connect to server');
    }
});

// Handle authentication errors
socket.on('connect_error', (error) => {

    if (error.message === 'Unauthorized') {

        window.location.replace('/login');
    }
});

// Handle message errors
socket.on('messageError', (error) => {

    alert(error);
});

// Handle disconnection
socket.on('disconnect', (reason) => {

    textarea.disabled = true;
    sendBtn.disabled = true;

    if (reason === 'io server disconnect') {

        window.location.replace('/login');
    }
});