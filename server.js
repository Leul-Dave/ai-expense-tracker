const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const OpenAI = require('openai');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const compression = require('compression');
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const session = require('express-session');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Security middleware
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
            fontSrc: ["'self'", "https://fonts.gstatic.com"],
            scriptSrc: ["'self'", "'unsafe-inline'"],
            scriptSrcAttr: ["'unsafe-inline'"],
            imgSrc: ["'self'", "data:", "https:"],
        },
    },
}));

// Rate limiting
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // limit each IP to 100 requests per windowMs
    message: { error: 'Too many requests from this IP, please try again later.' }
});

// Compression
app.use(compression());

// Apply rate limiting to API routes
app.use('/api/', limiter);

// Session configuration
app.use(session({
    secret: process.env.SESSION_SECRET || 'your-secret-key',
    resave: false,
    saveUninitialized: false,
    cookie: {
        secure: process.env.NODE_ENV === 'production',
        maxAge: 24 * 60 * 60 * 1000 // 24 hours
    }
}));

// Passport configuration
app.use(passport.initialize());
app.use(passport.session());

// Middleware
app.use(cors({
    origin: true,
    credentials: true
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.static('public'));

// Initialize OpenAI
const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY
});

// Initialize SQLite database
const db = new sqlite3.Database('./expenses_multiuser.db');

// Google OAuth Strategy (only if credentials are provided)
if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && 
    process.env.GOOGLE_CLIENT_ID !== 'your-google-client-id-here') {
    
    passport.use(new GoogleStrategy({
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL: "/auth/google/callback"
    }, async (accessToken, refreshToken, profile, done) => {
    try {
        // Check if user exists
        db.get('SELECT * FROM users WHERE google_id = ?', [profile.id], (err, user) => {
            if (err) {
                return done(err, null);
            }
            
            if (user) {
                // User exists, return user
                return done(null, user);
            } else {
                // Create new user
                const userData = {
                    google_id: profile.id,
                    username: profile.displayName || profile.emails[0].value.split('@')[0],
                    email: profile.emails[0].value,
                    avatar: profile.photos[0].value
                };
                
                db.run('INSERT INTO users (google_id, username, email, avatar) VALUES (?, ?, ?, ?)', 
                    [userData.google_id, userData.username, userData.email, userData.avatar], 
                    function(err) {
                        if (err) {
                            return done(err, null);
                        }
                        userData.id = this.lastID;
                        return done(null, userData);
                    }
                );
            }
        });
    } catch (error) {
        return done(error, null);
    }
    }));
} else {
    console.log('Google OAuth not configured. Please set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env file.');
}

// Passport serialization
passport.serializeUser((user, done) => {
    done(null, user.id);
});

passport.deserializeUser((id, done) => {
    db.get('SELECT * FROM users WHERE id = ?', [id], (err, user) => {
        done(err, user);
    });
});

// CSV file for raw inputs
const csvFilePath = './raw_expenses.csv';

// Initialize CSV file if it doesn't exist
if (!fs.existsSync(csvFilePath)) {
    fs.writeFileSync(csvFilePath, 'timestamp,username,raw_message,processed\n');
}

// Create tables if they don't exist
db.serialize(() => {
    // Users table (updated for Google OAuth)
    db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        google_id TEXT UNIQUE,
        username TEXT NOT NULL,
        email TEXT,
        avatar TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // Expenses table with user_id
    db.run(`CREATE TABLE IF NOT EXISTS expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        username TEXT NOT NULL,
        date TEXT NOT NULL,
        expense_type TEXT NOT NULL,
        amount REAL NOT NULL,
        description TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users (id)
    )`);
});

// Save raw input to CSV immediately
function saveRawInput(message, username = 'anonymous') {
    const timestamp = new Date().toISOString();
    const csvLine = `"${timestamp}","${username}","${message.replace(/"/g, '""')}",false\n`;
    fs.appendFileSync(csvFilePath, csvLine);
    return timestamp;
}

// Manual parsing fallback function
function parseManually(content, originalMessage) {
    console.log('Attempting manual parsing for:', originalMessage);
    
    // Extract numbers that might be amounts with more patterns
    const amountPatterns = [
        /\$(\d+(?:\.\d{1,2})?)/,  // $123.45
        /(\d+(?:\.\d{1,2})?)\s*(?:dollars?|bucks?|USD)/i,  // 123.45 dollars
        /(\d+(?:\.\d{1,2})?)\s*\$/,  // 123.45$
        /spent\s+(\d+(?:\.\d{1,2})?)/i,  // spent 123.45
        /cost\s+(\d+(?:\.\d{1,2})?)/i,  // cost 123.45
        /paid\s+(\d+(?:\.\d{1,2})?)/i,  // paid 123.45
        /(\d+(?:\.\d{1,2})?)/  // any number as fallback
    ];
    
    let amount = 10.00; // default
    for (const pattern of amountPatterns) {
        const match = originalMessage.match(pattern);
        if (match) {
            const parsedAmount = parseFloat(match[1]);
            if (!isNaN(parsedAmount) && parsedAmount > 0) {
                amount = parsedAmount;
                break;
            }
        }
    }
    
    // Enhanced keyword matching for categories
    const messageLC = originalMessage.toLowerCase();
    let category = 'personal'; // default
    
    // Groceries/Food keywords
    const groceryKeywords = ['food', 'restaurant', 'grocery', 'coffee', 'lunch', 'dinner', 'breakfast', 'snack', 'meal', 'eat', 'drink', 'cafe', 'pizza', 'burger', 'sandwich', 'supermarket', 'store'];
    // Leisure keywords
    const leisureKeywords = ['movie', 'game', 'entertainment', 'fun', 'party', 'concert', 'show', 'theater', 'cinema', 'hobby', 'sport', 'gym', 'book', 'music'];
    // Transportation keywords
    const transportKeywords = ['uber', 'taxi', 'bus', 'train', 'gas', 'transport', 'fuel', 'parking', 'metro', 'subway', 'flight', 'car', 'bike', 'ride'];
    // Subscription keywords
    const subscriptionKeywords = ['subscription', 'netflix', 'spotify', 'monthly', 'premium', 'plan', 'service', 'membership', 'annual'];
    
    if (groceryKeywords.some(keyword => messageLC.includes(keyword))) {
        category = 'groceries';
    } else if (leisureKeywords.some(keyword => messageLC.includes(keyword))) {
        category = 'leisure';
    } else if (transportKeywords.some(keyword => messageLC.includes(keyword))) {
        category = 'transportation';
    } else if (subscriptionKeywords.some(keyword => messageLC.includes(keyword))) {
        category = 'subscription';
    }
    
    // Create a clean description
    let description = originalMessage.trim();
    if (description.length > 50) {
        description = description.substring(0, 47) + '...';
    }
    
    // Remove common prefixes that might confuse the description
    description = description.replace(/^(spent|paid|cost|bought)\s+/i, '');
    
    const result = {
        date: new Date().toISOString().split('T')[0],
        expense_type: category,
        amount: amount,
        description: description
    };
    
    console.log('Manual parsing result:', result);
    return result;
}

// Expense categories (limited to 5 for trend analysis)
const EXPENSE_CATEGORIES = [
    'leisure',
    'personal', 
    'subscription',
    'groceries',
    'transportation'
];

// AI parsing function
async function parseExpenseMessage(message) {
    try {
        // Check if OpenAI API key is configured
        if (!process.env.OPENAI_API_KEY || process.env.OPENAI_API_KEY === 'your_openai_api_key_here') {
            throw new Error('OpenAI API key not configured. Please add your API key to the .env file.');
        }

        const prompt = `Parse this expense message and return ONLY a valid JSON object with no additional text, explanations, or formatting.

Message: "${message}"

Available categories: ${EXPENSE_CATEGORIES.join(', ')}

Return exactly this JSON structure:
{"date":"YYYY-MM-DD","expense_type":"category","amount":0.00,"description":"text"}

Rules:
- Use today's date: ${new Date().toISOString().split('T')[0]}
- Choose the best matching category from the list
- Amount must be a positive number
- Description should be concise
- Return ONLY the JSON object, nothing else`;

        // Add timeout to prevent hanging
        const timeoutPromise = new Promise((_, reject) => {
            setTimeout(() => reject(new Error('OpenAI API request timeout')), 15000); // 15 second timeout
        });
        
        const apiPromise = openai.chat.completions.create({
            model: "gpt-4o-mini",
            messages: [{ role: "user", content: prompt }],
            temperature: 0.1,
            max_tokens: 200
        });
        
        const response = await Promise.race([apiPromise, timeoutPromise]);

        let content = response.choices[0].message.content.trim();
        console.log('Raw AI Response:', content);
        
        // Clean up the response - remove any markdown formatting
        content = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
        console.log('Cleaned AI Response:', content);
        
        // Try to parse the JSON response with improved error handling
        let parsed;
        try {
            parsed = JSON.parse(content);
            console.log('Successfully parsed JSON:', parsed);
        } catch (jsonError) {
            console.error('Initial JSON Parse Error:', jsonError.message);
            console.error('Content that failed to parse:', content);
            
            // Try multiple extraction methods
            let extractedJson = null;
            
            // Method 1: Extract JSON object with nested braces support
            const jsonMatch = content.match(/\{(?:[^{}]|{[^{}]*})*\}/s);
            if (jsonMatch) {
                try {
                    extractedJson = JSON.parse(jsonMatch[0]);
                    console.log('Successfully parsed extracted JSON (method 1):', extractedJson);
                } catch (retryError) {
                    console.error('Method 1 extraction failed:', retryError.message);
                }
            }
            
            // Method 2: Try to find JSON between specific markers
            if (!extractedJson) {
                const markers = [
                    /```json\s*(\{.*?\})\s*```/s,
                    /```\s*(\{.*?\})\s*```/s,
                    /(\{[\s\S]*?\})/s
                ];
                
                for (const marker of markers) {
                    const match = content.match(marker);
                    if (match) {
                        try {
                            extractedJson = JSON.parse(match[1]);
                            console.log('Successfully parsed with marker extraction:', extractedJson);
                            break;
                        } catch (markerError) {
                            console.error('Marker extraction failed:', markerError.message);
                        }
                    }
                }
            }
            
            // Method 3: Try to fix common JSON issues
            if (!extractedJson) {
                try {
                    // Fix common issues like trailing commas, unquoted keys, etc.
                    let fixedContent = content
                        .replace(/,\s*}/g, '}')  // Remove trailing commas
                        .replace(/,\s*]/g, ']')  // Remove trailing commas in arrays
                        .replace(/(\w+):/g, '"$1":')  // Quote unquoted keys
                        .replace(/:\s*'([^']*)'/g, ': "$1"')  // Replace single quotes with double quotes
                        .replace(/\n/g, ' ')  // Remove newlines
                        .trim();
                    
                    const fixedMatch = fixedContent.match(/\{[^{}]*\}/);
                    if (fixedMatch) {
                        extractedJson = JSON.parse(fixedMatch[0]);
                        console.log('Successfully parsed with content fixing:', extractedJson);
                    }
                } catch (fixError) {
                    console.error('Content fixing failed:', fixError.message);
                }
            }
            
            if (extractedJson) {
                parsed = extractedJson;
            } else {
                console.error('All JSON extraction methods failed, using manual parsing');
                parsed = parseManually(content, message);
            }
        }
        
        // Validate required fields with detailed checking
        if (!parsed || typeof parsed !== 'object') {
            console.log('AI response validation failed - not an object, using manual parsing');
            parsed = parseManually(response.choices[0].message.content, message);
        } else {
            // Check each required field
            const requiredFields = ['date', 'expense_type', 'amount', 'description'];
            const missingFields = requiredFields.filter(field => 
                !parsed.hasOwnProperty(field) || 
                parsed[field] === null || 
                parsed[field] === undefined || 
                (typeof parsed[field] === 'string' && parsed[field].trim() === '')
            );
            
            if (missingFields.length > 0) {
                console.log(`Missing or invalid fields detected: ${missingFields.join(', ')}, using manual parsing fallback`);
                console.log('Parsed object:', parsed);
                parsed = parseManually(response.choices[0].message.content, message);
            }
            
            // Validate data types
            if (parsed.amount && (isNaN(parsed.amount) || typeof parsed.amount === 'string')) {
                console.log('Amount is not a valid number, attempting conversion');
                const numAmount = parseFloat(parsed.amount);
                if (isNaN(numAmount)) {
                    console.log('Amount conversion failed, using manual parsing');
                    parsed = parseManually(response.choices[0].message.content, message);
                } else {
                    parsed.amount = numAmount;
                }
            }
        }
        
        // Validate and clean the data
        const cleanedData = {
            date: parsed.date || new Date().toISOString().split('T')[0],
            expense_type: EXPENSE_CATEGORIES.includes(parsed.expense_type) ? parsed.expense_type : 'personal',
            amount: parseFloat(parsed.amount) || 0,
            description: String(parsed.description).trim() || 'Expense'
        };
        
        // Ensure amount is positive
        if (cleanedData.amount <= 0) {
            throw new Error('Invalid amount detected. Please specify a valid expense amount.');
        }
        
        return cleanedData;
    } catch (error) {
        console.error('Error parsing expense:', error);
        
        // Return specific error messages based on error type
        if (error.message.includes('API key') || error.message.includes('401')) {
            throw new Error('OpenAI API key not configured or invalid. Please check your API key in the .env file.');
        } else if (error.message.includes('quota') || error.message.includes('insufficient_quota')) {
            throw new Error('OpenAI API quota exceeded. Please check your OpenAI account billing.');
        } else if (error.message.includes('rate limit') || error.message.includes('429')) {
            throw new Error('OpenAI API rate limit exceeded. Please wait a moment and try again.');
        } else if (error.message.includes('timeout') || error.message.includes('ECONNRESET')) {
            throw new Error('Connection timeout. Please check your internet connection and try again.');
        } else if (error.message.includes('network') || error.message.includes('ENOTFOUND')) {
            throw new Error('Network error. Please check your internet connection.');
        } else {
            // For any other error, fall back to manual parsing
            console.log('AI parsing completely failed, using manual parsing as final fallback');
            try {
                return parseManually('', message);
            } catch (manualError) {
                console.error('Even manual parsing failed:', manualError);
                throw new Error('Failed to process expense message. Please try a simpler format.');
            }
        }
    }
}

// Simple user management
function getOrCreateUser(username) {
    return new Promise((resolve, reject) => {
        // First try to get existing user
        db.get('SELECT * FROM users WHERE username = ?', [username], (err, user) => {
            if (err) {
                reject(err);
                return;
            }
            
            if (user) {
                resolve(user);
            } else {
                // Create new user
                db.run('INSERT INTO users (username) VALUES (?)', [username], function(err) {
                    if (err) {
                        reject(err);
                        return;
                    }
                    resolve({ id: this.lastID, username });
                });
            }
        });
    });
}

// Routes
// Google OAuth routes (only if configured)
if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && 
    process.env.GOOGLE_CLIENT_ID !== 'your-google-client-id-here') {
    
    app.get('/auth/google',
        passport.authenticate('google', { scope: ['profile', 'email'] })
    );

    app.get('/auth/google/callback',
        passport.authenticate('google', { failureRedirect: '/login' }),
        (req, res) => {
            // Successful authentication, redirect to main app
            res.redirect('/');
        }
    );
} else {
    // Fallback routes when Google OAuth is not configured
    app.get('/auth/google', (req, res) => {
        res.redirect('/login.html?error=oauth_not_configured');
    });
    
    app.get('/auth/google/callback', (req, res) => {
        res.redirect('/login.html?error=oauth_not_configured');
    });
}

// Check authentication status
app.get('/api/auth/status', (req, res) => {
    if (req.isAuthenticated()) {
        res.json({
            authenticated: true,
            user: {
                id: req.user.id,
                username: req.user.username,
                email: req.user.email,
                avatar: req.user.avatar
            }
        });
    } else {
        res.json({ authenticated: false });
    }
});

// Logout route
app.post('/api/auth/logout', (req, res) => {
    req.logout((err) => {
        if (err) {
            return res.status(500).json({ error: 'Logout failed' });
        }
        res.json({ message: 'Logged out successfully' });
    });
});

// Middleware to check authentication
function requireAuth(req, res, next) {
    if (req.isAuthenticated()) {
        return next();
    }
    res.status(401).json({ error: 'Authentication required' });
}

// Simple login endpoint (fallback for non-Google auth)
app.post('/api/login', async (req, res) => {
    try {
        const { username } = req.body;
        
        if (!username || username.trim().length < 2) {
            return res.status(400).json({ error: 'Username must be at least 2 characters' });
        }
        
        const cleanUsername = username.trim().toLowerCase();
        const user = await getOrCreateUser(cleanUsername);
        
        res.json({ 
            message: 'Login successful', 
            userId: user.id,
            username: user.username
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Login failed' });
    }
});

// Get user info
app.get('/api/user/:username', async (req, res) => {
    try {
        const { username } = req.params;
        
        db.get('SELECT id, username, created_at FROM users WHERE username = ?', [username], (err, user) => {
            if (err) {
                console.error('Database error:', err);
                return res.status(500).json({ error: 'Database error' });
            }
            
            if (!user) {
                return res.status(404).json({ error: 'User not found' });
            }
            
            res.json(user);
        });
    } catch (error) {
        console.error('Get user error:', error);
        res.status(500).json({ error: 'Failed to get user info' });
    }
});

app.post('/api/expenses', requireAuth, async (req, res) => {
    try {
        const { message } = req.body;
        
        if (!message) {
            return res.status(400).json({ error: 'Message is required' });
        }

        // Use authenticated user
        const user = req.user;

        // Save raw input to CSV immediately
        const timestamp = saveRawInput(message, user.username);
        console.log('Raw input saved to CSV:', message, 'for user:', user.username);

        // Use manual parsing for immediate response
        const expenseData = parseManually('', message);
        expenseData.timestamp = timestamp;

        // Save to database with user info
        const stmt = db.prepare(`
            INSERT INTO expenses (user_id, username, date, expense_type, amount, description)
            VALUES (?, ?, ?, ?, ?, ?)
        `);

        stmt.run([
            user.id,
            user.username,
            expenseData.date,
            expenseData.expense_type,
            expenseData.amount,
            expenseData.description
        ], function(err) {
            if (err) {
                console.error('Database error:', err);
                return res.status(500).json({ error: 'Failed to save expense to database' });
            }

            res.json({
                id: this.lastID,
                user_id: user.id,
                username: user.username,
                ...expenseData,
                message: 'Expense recorded successfully'
            });
        });

        stmt.finalize();

    } catch (error) {
        console.error('Error processing expense:', error);
        
        // Ensure we always return valid JSON
        const errorMessage = error.message || 'Unknown error occurred';
        return res.status(500).json({ error: errorMessage });
    }
});

app.get('/api/expenses', requireAuth, (req, res) => {
    const user = req.user;
    
    db.all(`
        SELECT * FROM expenses 
        WHERE user_id = ?
        ORDER BY date DESC, created_at DESC
    `, [user.id], (err, rows) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({ error: 'Failed to fetch expenses' });
        }

        res.json(rows);
    });
});

// Batch process CSV with AI
app.post('/api/process-csv', async (req, res) => {
    try {
        if (!fs.existsSync(csvFilePath)) {
            return res.json({ message: 'No raw data to process', processed: 0, errors: 0 });
        }

        const csvData = fs.readFileSync(csvFilePath, 'utf8');
        const lines = csvData.split('\n').slice(1); // Skip header
        
        let processed = 0;
        let errors = 0;
        let updatedLines = ['timestamp,raw_message,processed']; // New CSV with header

        console.log('Starting batch processing...');
        console.log('Found lines:', lines.length);

        for (const line of lines) {
            if (!line.trim()) continue;
            
            console.log('Processing line:', line);
            
            // Parse CSV line correctly
            const csvParts = line.match(/"([^"]*)","([^"]*)",([^,]*)/)
            if (!csvParts) {
                console.log('Invalid CSV format, skipping line:', line);
                updatedLines.push(line);
                continue;
            }
            
            const [, timestamp, rawMessage, isProcessed] = csvParts;
            
            console.log('Extracted:', { timestamp, rawMessage, isProcessed });
            
            if (isProcessed === 'true') {
                updatedLines.push(line);
                continue;
            }

            try {
                console.log('Attempting AI processing for:', rawMessage);
                
                // Try AI parsing for this entry
                const aiResult = await parseExpenseMessage(rawMessage);
                
                console.log('AI result:', aiResult);
                
                // Find and update the expense in database
                await new Promise((resolve, reject) => {
                    db.run(`
                        UPDATE expenses 
                        SET expense_type = ?, amount = ?, description = ?
                        WHERE description LIKE ? AND date = ?
                    `, [
                        aiResult.expense_type,
                        aiResult.amount, 
                        aiResult.description,
                        `%${rawMessage.substring(0, 15)}%`,
                        aiResult.date
                    ], function(err) {
                        if (err) {
                            console.error('Database update error:', err);
                            reject(err);
                        } else {
                            console.log('Updated database record, changes:', this.changes);
                            resolve();
                        }
                    });
                });
                
                // Mark as processed
                updatedLines.push(`"${timestamp}","${rawMessage}",true`);
                processed++;
                
            } catch (error) {
                console.error('AI processing failed for:', rawMessage, error.message);
                // Keep original line unchanged
                updatedLines.push(line);
                errors++;
            }
        }

        // Write updated CSV
        fs.writeFileSync(csvFilePath, updatedLines.join('\n') + '\n');
        
        console.log('Batch processing complete:', { processed, errors });

        res.json({ 
            message: `AI processing complete: ${processed} entries processed, ${errors} errors`,
            processed,
            errors
        });

    } catch (error) {
        console.error('Batch processing error:', error);
        res.status(500).json({ error: 'Failed to process CSV data: ' + error.message });
    }
});

// Debug endpoint to test AI parsing
app.post('/api/debug-ai', async (req, res) => {
    try {
        const { message } = req.body;
        
        if (!message) {
            return res.status(400).json({ error: 'Message is required' });
        }

        console.log('Debug AI parsing for:', message);
        
        // Try AI parsing with detailed logging
        const aiResult = await parseExpenseMessage(message);
        
        res.json({
            success: true,
            input: message,
            aiResult: aiResult,
            timestamp: new Date().toISOString()
        });

    } catch (error) {
        console.error('Debug AI error:', error);
        res.json({
            success: false,
            input: req.body.message,
            error: error.message,
            timestamp: new Date().toISOString()
        });
    }
});

// Serve the main page
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Serve login page
app.get('/login', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// Health check endpoint
app.get('/health', (req, res) => {
    res.json({
        status: 'healthy',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        version: '1.0.0'
    });
});

// 404 handler
app.use('*', (req, res) => {
    res.status(404).json({ error: 'Route not found' });
});

// Global error handler
app.use((err, req, res, next) => {
    console.error('Global error:', err);
    res.status(500).json({ error: 'Internal server error' });
});

// Start server
const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 AI Expense Tracker running on port ${PORT}`);
    console.log(`🌐 Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log(`📊 Database: ${path.resolve('./expenses_multiuser.db')}`);
});

// Graceful shutdown
const gracefulShutdown = () => {
    console.log('Shutting down gracefully...');
    server.close(() => {
        console.log('HTTP server closed');
        db.close((err) => {
            if (err) {
                console.error('Database close error:', err.message);
            } else {
                console.log('Database connection closed');
            }
            process.exit(0);
        });
    });
};

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);