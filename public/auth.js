const form = document.querySelector('#authForm');

const errorMessage = document.querySelector('#error');

const button = form.querySelector('button');

form.addEventListener('submit', async (e) => {

    e.preventDefault();

    errorMessage.textContent = '';

    const username = document.querySelector(
        '#username'
    ).value.trim();

    const password = document.querySelector(
        '#password'
    ).value;

    const mode = form.dataset.mode;

    // Registration validation
    if (mode === 'register') {

        const confirmPassword = document.querySelector(
            '#confirmPassword'
        ).value;

        if (password !== confirmPassword) {

            errorMessage.textContent =
                'Passwords do not match';

            return;
        }
    }

    try {

        button.disabled = true;

        const response = await fetch(`/api/${mode}`, {

            method: 'POST',

            headers: {
                'Content-Type': 'application/json'
            },

            body: JSON.stringify({
                username,
                password
            })
        });

        const data = await response.json();

        if (response.ok) {

            if (mode === 'register') {

                alert('Account created successfully');

                window.location.href = '/login';

            } else {

                window.location.href = '/';
            }

        } else {

            errorMessage.textContent = data.message;
        }

    } catch (error) {

        errorMessage.textContent =
            'Unable to connect to the server';

    } finally {

        button.disabled = false;
    }
});