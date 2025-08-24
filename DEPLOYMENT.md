# AI Expense Tracker - Deployment Guide

## 🚀 Deploying to theassistant.top

This guide will help you deploy the multi-user AI Expense Tracker to your domain.

### Prerequisites

1. **Server Access**: SSH access to your server
2. **Node.js**: Version 16 or higher installed
3. **Domain**: theassistant.top pointing to your server
4. **SSL Certificate**: HTTPS setup (recommended: Let's Encrypt)
5. **OpenAI API Key**: From OpenAI platform
6. **Google OAuth** (optional): From Google Cloud Console

### Step 1: Server Setup

```bash
# Update system
sudo apt update && sudo apt upgrade -y

# Install Node.js (if not installed)
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt-get install -y nodejs

# Install PM2 for process management
sudo npm install -g pm2

# Create application directory
sudo mkdir -p /var/www/theassistant.top
sudo chown $USER:$USER /var/www/theassistant.top
```

### Step 2: Upload Application Files

Upload these files to `/var/www/theassistant.top/`:

```
├── server-multiuser.js
├── package.json
├── .env (create from .env.production template)
├── public/
│   ├── index-multiuser.html
│   ├── login.html
│   └── debug.html
└── README.md
```

### Step 3: Install Dependencies

```bash
cd /var/www/theassistant.top
npm install --production
```

### Step 4: Configure Environment Variables

```bash
# Copy and edit the production environment file
cp .env.production .env
nano .env
```

**Required Configuration:**

```env
# OpenAI API Key (get from https://platform.openai.com/)
OPENAI_API_KEY=sk-your-actual-openai-api-key

# Generate strong secrets (use: openssl rand -base64 32)
JWT_SECRET=your-generated-jwt-secret-here
SESSION_SECRET=your-generated-session-secret-here

# Google OAuth (optional but recommended)
GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret

# Domain
DOMAIN=theassistant.top

# Production mode
NODE_ENV=production
PORT=3000
```

### Step 5: Set Up Google OAuth (Optional)

1. Go to [Google Cloud Console](https://console.developers.google.com/)
2. Create a new project or select existing
3. Enable Google+ API
4. Create OAuth 2.0 credentials
5. Add authorized redirect URI: `https://theassistant.top/auth/google/callback`
6. Copy Client ID and Secret to your `.env` file

### Step 6: Set Up Reverse Proxy (Nginx)

Create Nginx configuration:

```bash
sudo nano /etc/nginx/sites-available/theassistant.top
```

```nginx
server {
    listen 80;
    server_name theassistant.top www.theassistant.top;
    return 301 https://$server_name$request_uri;
}

server {
    listen 443 ssl http2;
    server_name theassistant.top www.theassistant.top;

    # SSL Configuration (use certbot for Let's Encrypt)
    ssl_certificate /etc/letsencrypt/live/theassistant.top/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/theassistant.top/privkey.pem;

    # Security headers
    add_header X-Frame-Options DENY;
    add_header X-Content-Type-Options nosniff;
    add_header X-XSS-Protection "1; mode=block";

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

Enable the site:

```bash
sudo ln -s /etc/nginx/sites-available/theassistant.top /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

### Step 7: Set Up SSL Certificate

```bash
# Install certbot
sudo apt install certbot python3-certbot-nginx

# Get SSL certificate
sudo certbot --nginx -d theassistant.top -d www.theassistant.top
```

### Step 8: Start the Application

```bash
cd /var/www/theassistant.top

# Start with PM2
pm2 start server-multiuser.js --name "expense-tracker"

# Save PM2 configuration
pm2 save

# Set up PM2 to start on boot
pm2 startup
```

### Step 9: Test the Deployment

1. Visit `https://theassistant.top`
2. Try registering a new account
3. Test expense tracking functionality
4. Check Google OAuth (if configured)

### Step 10: Monitoring and Maintenance

```bash
# View logs
pm2 logs expense-tracker

# Monitor performance
pm2 monit

# Restart application
pm2 restart expense-tracker

# Update application
git pull  # if using git
npm install --production
pm2 restart expense-tracker
```

## 🔒 Security Considerations

1. **Environment Variables**: Never commit `.env` files to version control
2. **Database**: SQLite files are created automatically but consider PostgreSQL for high traffic
3. **Backups**: Regularly backup your database files
4. **Updates**: Keep dependencies updated
5. **Rate Limiting**: Built-in rate limiting is configured
6. **HTTPS**: Always use HTTPS in production

## 📊 Database Files

The application creates these SQLite files:
- `expenses_multiuser.db` - Main database
- `sessions.db` - Session storage

**Backup these files regularly!**

## 🔧 Troubleshooting

### Common Issues:

1. **Port 3000 already in use**:
   ```bash
   sudo lsof -i :3000
   sudo kill -9 <PID>
   ```

2. **Permission errors**:
   ```bash
   sudo chown -R $USER:$USER /var/www/theassistant.top
   ```

3. **Database errors**: Check file permissions and disk space

4. **OpenAI API errors**: Verify API key and billing status

### Logs Location:
- Application logs: `pm2 logs expense-tracker`
- Nginx logs: `/var/log/nginx/`
- System logs: `journalctl -u nginx`

## 📈 Scaling Considerations

For high traffic, consider:
1. **Database**: Migrate to PostgreSQL
2. **Caching**: Add Redis for sessions
3. **Load Balancing**: Multiple Node.js instances
4. **CDN**: For static assets
5. **Monitoring**: Add application monitoring

## 🆘 Support

If you encounter issues:
1. Check the logs first
2. Verify environment variables
3. Test API connectivity
4. Check database permissions

---

**Your AI Expense Tracker is now ready for production! 🎉**