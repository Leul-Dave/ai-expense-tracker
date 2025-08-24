const fetch = require('node-fetch');

async function testAIIntegration() {
    const testMessages = [
        "I spent $15.50 on lunch at McDonald's",
        "Bought groceries for 45 dollars",
        "Netflix subscription 12.99",
        "Uber ride cost me 8 bucks",
        "Movie tickets were 25",
        "Coffee and pastry $7.50"
    ];

    console.log('Testing AI Integration...\n');

    for (const message of testMessages) {
        try {
            console.log(`Testing: "${message}"`);
            
            const response = await fetch('http://localhost:3000/api/expenses', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ message })
            });

            if (response.ok) {
                const data = await response.json();
                console.log('✅ Success:', {
                    amount: data.amount,
                    category: data.expense_type,
                    description: data.description
                });
            } else {
                const error = await response.json();
                console.log('❌ Error:', error.error);
            }
        } catch (error) {
            console.log('❌ Network Error:', error.message);
        }
        
        console.log('---');
        
        // Wait a bit between requests to avoid rate limiting
        await new Promise(resolve => setTimeout(resolve, 1000));
    }
}

testAIIntegration().catch(console.error);