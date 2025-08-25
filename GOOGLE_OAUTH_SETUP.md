# Google OAuth Setup Guide

## Step 1: Create Google Cloud Project

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select an existing one
3. Enable the Google+ API (or Google People API)

## Step 2: Create OAuth 2.0 Credentials

1. Go to **APIs & Services** > **Credentials**
2. Click **Create Credentials** > **OAuth 2.0 Client IDs**
3. Choose **Web application**
4. Set the following:
   - **Name**: Expense Tracker
   - **Authorized JavaScript origins**: 
     - `http://localhost:3000`
     - `https://yourdomain.com` (for production)
   - **Authorized redirect URIs**:
     - `http://localhost:3000/auth/google/callback`
     - `https://yourdomain.com/auth/google/callback` (for production)

## Step 3: Update Environment Variables

1. Copy your **Client ID** and **Client Secret** from Google Cloud Console
2. Update your `.env` file:

```env
GOOGLE_CLIENT_ID=your-actual-client-id-here
GOOGLE_CLIENT_SECRET=your-actual-client-secret-here
SESSION_SECRET=your-super-secret-session-key-change-this-too
```

## Step 4: Restart the Server

After updating the `.env` file, restart your server:

```bash
npm start
```

## How It Works

1. **Login Page**: Users can click "Sign in with Google" button
2. **Google OAuth**: Redirects to Google for authentication
3. **Callback**: Google redirects back with user info
4. **Database**: User info is stored in SQLite database
5. **Session**: User stays logged in via session cookies

## Features Added

- ✅ Google OAuth integration
- ✅ User profile with avatar
- ✅ Secure session management
- ✅ Protected API routes
- ✅ Fallback to username login
- ✅ Logout functionality

## Testing

1. Go to `http://localhost:3000/login.html`
2. Click "Sign in with Google"
3. Complete Google authentication
4. You'll be redirected to the main app with your Google profile

## Database Schema

The users table now supports Google OAuth:

```sql
CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    google_id TEXT UNIQUE,
    username TEXT NOT NULL,
    email TEXT,
    avatar TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

## Security Notes

- Sessions are secure in production (HTTPS only)
- Google OAuth provides secure authentication
- API routes are protected with authentication middleware
- User data is stored securely in SQLite database