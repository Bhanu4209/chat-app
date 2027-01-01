// ==================================================
// 1. CONNECT TO SOCKET.IO SERVER
// ==================================================

const socket = io();


// ==================================================
// 2. VARIABLES
// ==================================================

// Currently logged-in user
let currentUser = null;

// Currently selected private user
let selectedUser = null;

// Currently selected group
let selectedGroup = null;

// Registered users
let users = [];

// Available groups
let groups = [];

// Unread messages
const unreadMessages = new Map();

// Unsent message drafts
const drafts = new Map();

// Track messages waiting for confirmation
const pending = new Set();


// ==================================================
// 3. GET HTML ELEMENTS
// ==================================================

const app = document.querySelector('.app');

const usersList = document.querySelector('#usersList');

const groupsList = document.querySelector('#groupsList');

const searchUser = document.querySelector('#searchUser');

const welcomeScreen = document.querySelector('#welcomeScreen');

const chatWindow = document.querySelector('#chatWindow');

const messageArea = document.querySelector('#messageArea');

const textarea = document.querySelector('#message');

const sendBtn = document.querySelector('#sendBtn');

const logoutBtn = document.querySelector('#logoutBtn');

const backBtn = document.querySelector('#backBtn');

const chatUsername = document.querySelector('#chatUsername');

const chatAvatar = document.querySelector('#chatAvatar');

const chatStatus = document.querySelector('#chatStatus');


// ==================================================
// 4. GROUP HTML ELEMENTS
// ==================================================

const newGroupBtn = document.querySelector('#newGroupBtn');

const groupModal = document.querySelector('#groupModal');

const closeGroupModal = document.querySelector('#closeGroupModal');

const groupForm = document.querySelector('#groupForm');

const groupNameInput = document.querySelector('#groupName');

const groupMembersList = document.querySelector('#groupMembersList');

const createGroupBtn = document.querySelector('#createGroupBtn');

const selectedCount = document.querySelector('#selectedCount');

const groupError = document.querySelector('#groupError');


// ==================================================
// 5. GET CURRENT USER
// ==================================================

socket.on('currentUser', (user) => {

    currentUser = user;

    // Display logged-in username
    document.querySelector('#currentUser').textContent =
        user.username;

    // Display first letter of username
    document.querySelector('#myAvatar').textContent =
        user.username[0].toUpperCase();

    // Reload conversation after reconnection
    if (selectedUser || selectedGroup) {

        enableChat();

        loadHistory();
    }
});


// ==================================================
// 6. GET ALL REGISTERED USERS
// ==================================================

socket.on('usersList', (userList) => {

    if (!currentUser) return;

    // Remove yourself from the users list
    users = userList.filter(
        user => user.id !== currentUser.id
    );

    renderUsers();

    // Update selected user's online status
    if (selectedUser) {

        const updatedUser = users.find(
            user => user.id === selectedUser.id
        );

        if (updatedUser) {

            selectedUser = updatedUser;

            chatStatus.textContent =
                selectedUser.online ? 'Online' : 'Offline';

            chatStatus.className =
                selectedUser.online
                    ? 'online-text'
                    : 'offline-text';
        }
    }
});


// ==================================================
// 7. DISPLAY USERS IN SIDEBAR
// ==================================================

function renderUsers() {

    usersList.replaceChildren();

    const searchText = searchUser.value
        .trim()
        .toLowerCase();

    // Filter users according to search
    const filteredUsers = users.filter(user =>

        user.username.toLowerCase().includes(searchText)

    );

    if (filteredUsers.length === 0) {

        const empty = document.createElement('p');

        empty.textContent = 'No users found';

        empty.style.padding = '20px';

        usersList.appendChild(empty);

        return;
    }

    filteredUsers.forEach((user) => {

        // Create user button
        const userItem = document.createElement('button');

        userItem.className = 'user-item';

        // Highlight selected user
        if (selectedUser?.id === user.id) {

            userItem.classList.add('active');
        }

        // Profile avatar
        const avatar = document.createElement('div');

        avatar.className = 'avatar';

        avatar.textContent =
            user.username[0].toUpperCase();

        // User details
        const details = document.createElement('div');

        details.className = 'user-details';

        const username = document.createElement('strong');

        username.textContent = user.username;

        // Online or offline status
        const status = document.createElement('small');

        status.textContent = user.online
            ? 'Online'
            : 'Offline';

        status.className = user.online
            ? 'online-text'
            : 'offline-text';

        details.append(username, status);

        userItem.append(avatar, details);

        // Display unread messages count
        const key = 'user-' + user.id;

        const count = unreadMessages.get(key) || 0;

        if (count > 0) {

            const badge = document.createElement('span');

            badge.className = 'unread';

            badge.textContent = count;

            userItem.appendChild(badge);
        }

        // Open personal conversation
        userItem.addEventListener('click', () => {

            openPrivateChat(user);
        });

        usersList.appendChild(userItem);
    });
}


// ==================================================
// 8. SEARCH USERS
// ==================================================

searchUser.addEventListener('input', () => {

    renderUsers();
});


// ==================================================
// 9. GET CURRENT CONVERSATION ID
// ==================================================

function getChatKey() {

    if (selectedGroup) {

        return 'group-' + selectedGroup.id;
    }

    if (selectedUser) {

        return 'user-' + selectedUser.id;
    }

    return null;
}


// ==================================================
// 10. ENABLE MESSAGE INPUT
// ==================================================

function enableChat() {

    // Hide welcome screen
    welcomeScreen.hidden = true;

    // Show chat window
    chatWindow.hidden = false;

    // Mobile responsive layout
    app.classList.add('chat-open');

    // Allow typing
    textarea.disabled = false;

    // Enable sending when connected
    sendBtn.disabled =
        !socket.connected || pending.has(getChatKey());

    // Focus on message input
    textarea.focus();
}


// ==================================================
// 11. OPEN PERSONAL CHAT
// ==================================================

function openPrivateChat(user) {

    // Save previous draft
    if (getChatKey()) {

        drafts.set(getChatKey(), textarea.value);
    }

    // Select private user
    selectedUser = user;

    // Remove group selection
    selectedGroup = null;

    // Clear old messages
    messageArea.replaceChildren();

    // Restore draft
    textarea.value = drafts.get(getChatKey()) || '';

    // Remove unread count
    unreadMessages.delete(getChatKey());

    // Display username
    chatUsername.textContent = user.username;

    // Display avatar
    chatAvatar.textContent =
        user.username[0].toUpperCase();

    // Display online status
    chatStatus.textContent = user.online
        ? 'Online'
        : 'Offline';

    chatStatus.className = user.online
        ? 'online-text'
        : 'offline-text';

    // Enable input
    enableChat();

    // Update sidebar
    renderUsers();

    renderGroups();

    // Load previous messages
    loadHistory();
}


// ==================================================
// 12. OPEN GROUP CHAT
// ==================================================

function openGroupChat(group) {

    // Save previous draft
    if (getChatKey()) {

        drafts.set(getChatKey(), textarea.value);
    }

    // Select group
    selectedGroup = group;

    // Remove private user selection
    selectedUser = null;

    // Clear old messages
    messageArea.replaceChildren();

    // Restore group draft
    textarea.value = drafts.get(getChatKey()) || '';

    // Remove unread count
    unreadMessages.delete(getChatKey());

    // Display group name
    chatUsername.textContent = group.group_name;

    // Display group avatar
    chatAvatar.textContent = '👥';

    // Display member count
    chatStatus.textContent =
        group.member_count + ' members';

    chatStatus.className = '';

    // Enable typing
    enableChat();

    // Refresh sidebar
    renderUsers();

    renderGroups();

    // Load previous group messages
    loadHistory();
}


// ==================================================
// 13. REQUEST CHAT HISTORY
// ==================================================

function loadHistory() {

    if (!socket.connected) return;

    // Request group messages
    if (selectedGroup) {

        socket.emit(
            'loadGroupChat',
            Number(selectedGroup.id)
        );

    } else if (selectedUser) {

        // Request private messages
        socket.emit(
            'loadPrivateChat',
            Number(selectedUser.id)
        );
    }
}


// ==================================================
// 14. RECEIVE PRIVATE CHAT HISTORY
// ==================================================

socket.on('chatHistory', (data) => {

    // Ignore messages from other conversations
    if (
        !selectedUser ||
        Number(selectedUser.id) !== Number(data.userId)
    ) {
        return;
    }

    displayHistory(data.messages);
});


// ==================================================
// 15. RECEIVE GROUP CHAT HISTORY
// ==================================================

socket.on('groupChatHistory', (data) => {

    if (
        !selectedGroup ||
        Number(selectedGroup.id) !== Number(data.groupId)
    ) {
        return;
    }

    displayHistory(data.messages);
});


// ==================================================
// 16. DISPLAY PREVIOUS MESSAGES
// ==================================================

function displayHistory(messages) {

    // Preserve live messages received while loading
    const savedMessages = new Map();

    messages.forEach((msg) => {

        savedMessages.set(Number(msg.id), msg);
    });

    // Keep any newer messages already displayed
    messageArea.querySelectorAll('.message').forEach(node => {

        if (node.messageData) {

            savedMessages.set(
                Number(node.messageData.id),
                node.messageData
            );
        }
    });

    messageArea.replaceChildren();

    // Sort messages from oldest to newest
    const sortedMessages = [...savedMessages.values()]
        .sort((a, b) => a.id - b.id);

    sortedMessages.forEach((msg) => {

        appendMessage(msg);
    });

    scrollToBottom();
}


// ==================================================
// 17. SEND PRIVATE OR GROUP MESSAGE
// ==================================================

function sendMessage() {

    const message = textarea.value.trim();

    // Prevent empty messages
    if (!message) return;

    // Check server connection
    if (!socket.connected) {

        alert('Server disconnected');

        return;
    }

    // Check whether a conversation is selected
    if (!selectedUser && !selectedGroup) {

        alert('Please select a user or group');

        return;
    }

    const chatKey = getChatKey();

    // Prevent duplicate sends
    if (pending.has(chatKey)) return;

    const originalText = textarea.value;

    let eventName;

    let messageData;


    // ---------------- GROUP MESSAGE ----------------

    if (selectedGroup) {

        eventName = 'groupMessage';

        messageData = {

            groupId: Number(selectedGroup.id),

            message: message
        };

    } else {

        // ---------------- PRIVATE MESSAGE ----------------

        eventName = 'privateMessage';

        messageData = {

            receiverId: Number(selectedUser.id),

            message: message
        };
    }

    pending.add(chatKey);

    sendBtn.disabled = true;

    // Send message to server
    socket.timeout(10000).emit(

        eventName,

        messageData,

        (error, response) => {

            pending.delete(chatKey);

            // Enable send button again
            if (getChatKey() === chatKey) {

                sendBtn.disabled = !socket.connected;
            }

            // Handle timeout
            if (error) {

                alert('Check your chat before sending again.');

                return;
            }

            // Handle server error
            if (!response?.success) {

                alert(
                    response?.error || 'Unable to send message'
                );

                return;
            }

            // Clear input after successful save
            if (
                getChatKey() === chatKey &&
                textarea.value === originalText
            ) {

                textarea.value = '';

                drafts.delete(chatKey);

                textarea.focus();

            } else if (
                drafts.get(chatKey) === originalText
            ) {

                drafts.delete(chatKey);
            }
        }
    );
}


// ==================================================
// 18. SEND BUTTON
// ==================================================

sendBtn.addEventListener('click', sendMessage);


// ==================================================
// 19. SEND USING ENTER KEY
// ==================================================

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


// ==================================================
// 20. RECEIVE PRIVATE MESSAGES
// ==================================================

socket.on('privateMessage', (msg) => {

    if (!currentUser) return;

    const isMyMessage =
        msg.sender_id === currentUser.id;

    const otherUserId = isMyMessage
        ? msg.receiver_id
        : msg.sender_id;

    // Display message if conversation is open
    if (selectedUser?.id === otherUserId) {

        appendMessage(msg);

        scrollToBottom();

    } else if (!isMyMessage) {

        // Increase unread count
        const key = 'user-' + otherUserId;

        const count = unreadMessages.get(key) || 0;

        unreadMessages.set(key, count + 1);

        renderUsers();
    }
});


// ==================================================
// 21. RECEIVE GROUP MESSAGES
// ==================================================

socket.on('groupMessage', (msg) => {

    if (!currentUser) return;

    // Check whether the group is currently open
    if (selectedGroup?.id === msg.group_id) {

        appendMessage(msg);

        scrollToBottom();

    } else if (msg.sender_id !== currentUser.id) {

        // Increase group unread count
        const key = 'group-' + msg.group_id;

        const count = unreadMessages.get(key) || 0;

        unreadMessages.set(key, count + 1);

        renderGroups();
    }
});


// ==================================================
// 22. DISPLAY MESSAGE BUBBLES
// ==================================================

function appendMessage(msg) {

    const messageDiv = document.createElement('div');

    // Save message information for history merging
    messageDiv.messageData = msg;

    // Identify incoming and outgoing messages
    const type = msg.sender_id === currentUser.id
        ? 'outgoing'
        : 'incoming';

    messageDiv.classList.add('message', type);

    // Show sender name in group messages
    if (msg.group_id != null) {

        const senderName = document.createElement('strong');

        senderName.className = 'sender-name';

        senderName.textContent =
            type === 'outgoing'
                ? 'You'
                : msg.sender_name;

        messageDiv.appendChild(senderName);
    }

    // Message content
    const text = document.createElement('p');

    text.textContent = msg.message;

    // Message time
    const time = document.createElement('small');

    time.textContent = new Date(
        msg.created_at
    ).toLocaleTimeString([], {

        hour: '2-digit',

        minute: '2-digit'
    });

    messageDiv.append(text, time);

    messageArea.appendChild(messageDiv);
}


// ==================================================
// 23. AUTO SCROLL
// ==================================================

function scrollToBottom() {

    messageArea.scrollTop =
        messageArea.scrollHeight;
}


// ==================================================
// 24. RECEIVE GROUP LIST
// ==================================================

socket.on('groupsList', (groupList) => {

    groups = groupList;

    renderGroups();
});


// ==================================================
// 25. DISPLAY GROUPS IN SIDEBAR
// ==================================================

function renderGroups() {

    groupsList.replaceChildren();

    if (groups.length === 0) {

        const empty = document.createElement('p');

        empty.className = 'empty-groups';

        empty.textContent = 'No groups yet';

        groupsList.appendChild(empty);

        return;
    }

    groups.forEach((group) => {

        const groupItem = document.createElement('button');

        groupItem.type = 'button';

        groupItem.className = 'group-item';

        if (selectedGroup?.id === group.id) {

            groupItem.classList.add('active');
        }

        // Group avatar
        const avatar = document.createElement('div');

        avatar.className = 'group-avatar';

        avatar.textContent = '👥';

        // Group details
        const details = document.createElement('div');

        details.className = 'group-details';

        // Group name
        const name = document.createElement('h4');

        name.textContent = group.group_name;

        // Member count
        const info = document.createElement('small');

        info.textContent =
            group.member_count + ' members';

        if (group.role === 'admin') {

            info.textContent += ' • Admin';
        }

        details.append(name, info);

        groupItem.append(avatar, details);

        // Unread count
        const key = 'group-' + group.id;

        const count = unreadMessages.get(key) || 0;

        if (count > 0) {

            const badge = document.createElement('span');

            badge.className = 'unread';

            badge.textContent = count;

            groupItem.appendChild(badge);
        }

        // Open selected group
        groupItem.addEventListener('click', () => {

            openGroupChat(group);
        });

        groupsList.appendChild(groupItem);
    });
}


// ==================================================
// 26. OPEN GROUP CREATION POPUP
// ==================================================

newGroupBtn.addEventListener('click', () => {

    if (!socket.connected || !currentUser) {

        alert('Please wait for server connection');

        return;
    }

    groupForm.reset();

    groupError.textContent = '';

    renderGroupMembers();

    groupModal.showModal();

    groupNameInput.focus();
});


// ==================================================
// 27. CLOSE GROUP CREATION POPUP
// ==================================================

closeGroupModal.addEventListener('click', () => {

    groupModal.close();
});


// ==================================================
// 28. DISPLAY MEMBERS FOR GROUP CREATION
// ==================================================

function renderGroupMembers() {

    groupMembersList.replaceChildren();

    selectedCount.textContent = '0 members selected';

    if (users.length === 0) {

        groupMembersList.textContent =
            'No registered users available';

        return;
    }

    users.forEach((user) => {

        const memberItem = document.createElement('label');

        memberItem.className = 'member-item';

        // Checkbox
        const checkbox = document.createElement('input');

        checkbox.type = 'checkbox';

        checkbox.value = user.id;

        checkbox.addEventListener(
            'change',
            updateSelectedCount
        );

        // Member profile
        const avatar = document.createElement('div');

        avatar.className = 'member-avatar';

        avatar.textContent =
            user.username[0].toUpperCase();

        // Member name
        const memberName = document.createElement('span');

        memberName.className = 'member-name';

        memberName.textContent = user.username;

        memberItem.append(
            checkbox,
            avatar,
            memberName
        );

        groupMembersList.appendChild(memberItem);
    });
}


// ==================================================
// 29. COUNT SELECTED MEMBERS
// ==================================================

function updateSelectedCount() {

    const checkedMembers =
        groupMembersList.querySelectorAll(
            'input[type="checkbox"]:checked'
        );

    selectedCount.textContent =
        checkedMembers.length + ' members selected';
}


// ==================================================
// 30. CREATE NEW GROUP
// ==================================================

groupForm.addEventListener('submit', (e) => {

    e.preventDefault();

    groupError.textContent = '';

    if (createGroupBtn.disabled) return;

    if (!socket.connected) {

        groupError.textContent = 'Server disconnected';

        return;
    }

    // Read group name
    const groupName = groupNameInput.value.trim();

    // Read selected members
    const checkedMembers =
        groupMembersList.querySelectorAll(
            'input[type="checkbox"]:checked'
        );

    // Convert member IDs to numbers
    const members = Array.from(
        checkedMembers
    ).map(member => Number(member.value));

    // Validate group name
    if (!groupName) {

        groupError.textContent =
            'Enter a group name';

        return;
    }

    // Validate members
    if (members.length === 0) {

        groupError.textContent =
            'Select at least one member';

        return;
    }

    createGroupBtn.disabled = true;

    createGroupBtn.textContent = 'Creating...';

    // Send group details to server
    socket.timeout(10000).emit(

        'createGroup',

        {
            groupName,
            members
        },

        (error, response) => {

            createGroupBtn.disabled = false;

            createGroupBtn.textContent = 'Create Group';

            if (error) {

                groupError.textContent =
                    'Check group list before retrying';

                return;
            }

            if (!response?.success) {

                groupError.textContent =
                    response?.error || 'Group creation failed';

                return;
            }

            // Close popup
            groupModal.close();

            groupForm.reset();

            // Open newly created group
            const newGroup = groups.find(
                group => group.id === response.groupId
            );

            if (newGroup) {

                openGroupChat(newGroup);
            }
        }
    );
});


// ==================================================
// 31. MOBILE BACK BUTTON
// ==================================================

backBtn.addEventListener('click', () => {

    // Save current draft
    if (getChatKey()) {

        drafts.set(getChatKey(), textarea.value);
    }

    selectedUser = null;

    selectedGroup = null;

    app.classList.remove('chat-open');

    chatWindow.hidden = true;

    welcomeScreen.hidden = false;

    messageArea.replaceChildren();

    renderUsers();

    renderGroups();
});


// ==================================================
// 32. LOGOUT
// ==================================================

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


// ==================================================
// 33. HANDLE MESSAGE ERRORS
// ==================================================

socket.on('messageError', (error) => {

    console.error(error);

    alert(error);
});


// ==================================================
// 34. HANDLE AUTHENTICATION ERRORS
// ==================================================

socket.on('connect_error', (error) => {

    console.error(error.message);

    if (error.message === 'Unauthorized') {

        window.location.replace('/login');
    }
});


// ==================================================
// 35. HANDLE SERVER DISCONNECTION
// ==================================================

socket.on('disconnect', (reason) => {

    console.log('Server disconnected');

    sendBtn.disabled = true;

    if (reason === 'io server disconnect') {

        window.location.replace('/login');
    }
});