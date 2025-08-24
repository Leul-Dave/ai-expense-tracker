# 🤖 AI Expense Tracker

A multi-user AI-powered expense tracking application that automatically categorizes and processes expenses using OpenAI's GPT models.

## 🌟 Features

- **Multi-User Support**: Each user has their own expense data
- **AI-Powered Processing**: Automatic expense categorization and amount extraction
- **Real-time Processing**: Instant expense recording with manual parsing
- **Clean Interface**: Modern, responsive design
- **Secure**: Rate limiting, input validation, and security headers

## 🚀 Live Demo

Visit: [https://theassistant.top](https://theassistant.top)

## 🛠️ Technology Stack

- **Backend**: Node.js, Express.js
- **Database**: SQLite (production-ready)
- **AI**: OpenAI GPT-4
- **Frontend**: Vanilla JavaScript, HTML5, CSS3
- **Security**: Helmet, Rate Limiting, CORS

## 📱 How to Use

1. Visit the website
2. Enter any username (2+ characters)
3. Start adding expenses in natural language
4. View your expense history and statistics
5. AI automatically categorizes and processes your expenses

## 🔧 Local Development

```bash
# Clone the repository
git clone <your-repo-url>
cd ai-expense-tracker

# Install dependencies
npm install

# Create .env file with your OpenAI API key
echo "OPENAI_API_KEY=your-api-key-here" > .env

# Start development server
npm run dev
```

## 🌐 Deployment

This app is configured for easy deployment on Render.com with custom domain support.

## 📊 API Endpoints

- `POST /api/login` - User authentication
- `POST /api/expenses` - Add new expense
- `GET /api/expenses?username=<username>` - Get user expenses
- `GET /health` - Health check

## 🔒 Security Features

- Rate limiting (100 requests per 15 minutes)
- Security headers with Helmet
- Input validation and sanitization
- CORS protection
- Environment variable protection

## 📈 Performance

- Gzip compression enabled
- Optimized database queries
- Efficient caching strategies
- Graceful error handling

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Submit a pull request

## 📄 License

MIT License - see LICENSE file for details.

---

Built with ❤️ for efficient expense tracking