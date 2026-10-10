const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const session = require('express-session');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3001;

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

// Middleware
app.use(helmet());
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:5173',
  credentials: true
}));
app.use(express.json());
app.use(morgan('dev'));
app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false
}));
app.use(passport.initialize());
app.use(passport.session());

// Passport configuration
passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackURL: "/auth/google/callback"
  },
  async (accessToken, refreshToken, profile, done) => {
    try {
      // Check if user exists
      const userResult = await pool.query(
        'SELECT * FROM users WHERE google_id = $1',
        [profile.id]
      );

      if (userResult.rows.length > 0) {
        // User exists
        return done(null, userResult.rows[0]);
      } else {
        // Create new user
        const newUser = await pool.query(
          'INSERT INTO users (google_id, email, name) VALUES ($1, $2, $3) RETURNING *',
          [profile.id, profile.emails[0].value, profile.displayName]
        );
        return done(null, newUser.rows[0]);
      }
    } catch (err) {
      return done(err, null);
    }
  }
));

passport.serializeUser((user, done) => {
  done(null, user.id);
});

passport.deserializeUser(async (id, done) => {
  try {
    const result = await pool.query('SELECT * FROM users WHERE id = $1', [id]);
    done(null, result.rows[0]);
  } catch (err) {
    done(err, null);
  }
});

// JWT middleware
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access token required' });
  }

  jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Invalid or expired token' });
    }
    req.user = user;
    next();
  });
};

// ========== AUTH ROUTES ==========

// Email/Password Registration
app.post('/auth/register', async (req, res) => {
  try {
    const { email, password, name } = req.body;

    // Check if user exists
    const existingUser = await pool.query(
      'SELECT * FROM users WHERE email = $1',
      [email]
    );

    if (existingUser.rows.length > 0) {
      return res.status(400).json({ error: 'User already exists' });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create user
    const newUser = await pool.query(
      'INSERT INTO users (email, password, name) VALUES ($1, $2, $3) RETURNING id, email, name',
      [email, hashedPassword, name]
    );

    // Generate JWT
    const token = jwt.sign(
      { id: newUser.rows[0].id, email: newUser.rows[0].email },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({
      token,
      user: newUser.rows[0]
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Email/Password Login
app.post('/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    // Get user
    const userResult = await pool.query(
      'SELECT * FROM users WHERE email = $1',
      [email]
    );

    if (userResult.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const user = userResult.rows[0];

    // Account was created via Google OAuth and has no password set.
    // bcrypt.compare throws "Illegal arguments: string, object" on a null hash,
    // which surfaced to the client as a 500 "Server error".
    if (!user.password) {
      return res.status(401).json({ error: 'This account uses Google Sign-In. Please use the "Continue with Google" button.' });
    }

    // Check password
    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Generate JWT
    const token = jwt.sign(
      { id: user.id, email: user.email },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name
      }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Google OAuth routes
app.get('/auth/google',
  passport.authenticate('google', { scope: ['profile', 'email'] })
);

app.get('/auth/google/callback',
  passport.authenticate('google', { failureRedirect: '/login' }),
  (req, res) => {
    // Generate JWT
    const token = jwt.sign(
      { id: req.user.id, email: req.user.email },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    // Redirect to frontend with token
    res.redirect(`${process.env.FRONTEND_URL}?token=${token}`);
  }
);

// ========== USER ROUTES ==========

// Get user profile
app.get('/api/user/profile', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, email, name, monthly_income, theme FROM users WHERE id = $1',
      [req.user.id]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update user settings
app.put('/api/user/settings', authenticateToken, async (req, res) => {
  try {
    const { monthly_income, theme } = req.body;

    const result = await pool.query(
      'UPDATE users SET monthly_income = $1, theme = $2 WHERE id = $3 RETURNING monthly_income, theme',
      [monthly_income, theme, req.user.id]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ========== CATEGORY ROUTES ==========

// Get all categories
app.get('/api/categories', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM categories WHERE user_id = $1 ORDER BY name',
      [req.user.id]
    );

    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Create category
app.post('/api/categories', authenticateToken, async (req, res) => {
  try {
    const { name, limit } = req.body;

    const result = await pool.query(
      'INSERT INTO categories (user_id, name, limit_amount, spent) VALUES ($1, $2, $3, 0) RETURNING *',
      [req.user.id, name, limit]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update category
app.put('/api/categories/:id', authenticateToken, async (req, res) => {
  try {
    const { name, limit } = req.body;

    const result = await pool.query(
      'UPDATE categories SET name = $1, limit_amount = $2 WHERE id = $3 AND user_id = $4 RETURNING *',
      [name, limit, req.params.id, req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Category not found' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete category
app.delete('/api/categories/:id', authenticateToken, async (req, res) => {
  try {
    await pool.query(
      'DELETE FROM categories WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user.id]
    );

    res.json({ message: 'Category deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ========== TRANSACTION ROUTES ==========

// Get all transactions
app.get('/api/transactions', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT t.*, c.name as category_name 
       FROM transactions t 
       LEFT JOIN categories c ON t.category_id = c.id 
       WHERE t.user_id = $1 
       ORDER BY t.date DESC`,
      [req.user.id]
    );

    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Create transaction
app.post('/api/transactions', authenticateToken, async (req, res) => {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    const { category_id, amount, description, date, week_key } = req.body;

    // Insert transaction
    const transactionResult = await client.query(
      `INSERT INTO transactions (user_id, category_id, amount, description, date, week_key) 
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [req.user.id, category_id, amount, description, date, week_key]
    );

    // Update category spent amount
    await client.query(
      'UPDATE categories SET spent = spent + $1 WHERE id = $2 AND user_id = $3',
      [amount, category_id, req.user.id]
    );

    await client.query('COMMIT');

    res.json(transactionResult.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
});

// Update transaction
app.put('/api/transactions/:id', authenticateToken, async (req, res) => {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    const { category_id, amount, description, date, week_key } = req.body;

    // Get old transaction
    const oldTransactionResult = await client.query(
      'SELECT * FROM transactions WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user.id]
    );

    if (oldTransactionResult.rows.length === 0) {
      return res.status(404).json({ error: 'Transaction not found' });
    }

    const oldTransaction = oldTransactionResult.rows[0];

    // Update transaction
    const transactionResult = await client.query(
      `UPDATE transactions 
       SET category_id = $1, amount = $2, description = $3, date = $4, week_key = $5 
       WHERE id = $6 AND user_id = $7 RETURNING *`,
      [category_id, amount, description, date, week_key, req.params.id, req.user.id]
    );

    // Adjust category spent amounts
    if (oldTransaction.category_id === category_id) {
      // Same category - adjust the difference
      const diff = amount - oldTransaction.amount;
      await client.query(
        'UPDATE categories SET spent = spent + $1 WHERE id = $2 AND user_id = $3',
        [diff, category_id, req.user.id]
      );
    } else {
      // Different category - subtract from old, add to new
      await client.query(
        'UPDATE categories SET spent = spent - $1 WHERE id = $2 AND user_id = $3',
        [oldTransaction.amount, oldTransaction.category_id, req.user.id]
      );
      await client.query(
        'UPDATE categories SET spent = spent + $1 WHERE id = $2 AND user_id = $3',
        [amount, category_id, req.user.id]
      );
    }

    await client.query('COMMIT');

    res.json(transactionResult.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
});

// Delete transaction
app.delete('/api/transactions/:id', authenticateToken, async (req, res) => {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    // Get transaction
    const transactionResult = await client.query(
      'SELECT * FROM transactions WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user.id]
    );

    if (transactionResult.rows.length === 0) {
      return res.status(404).json({ error: 'Transaction not found' });
    }

    const transaction = transactionResult.rows[0];

    // Delete transaction
    await client.query(
      'DELETE FROM transactions WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user.id]
    );

    // Update category spent amount
    await client.query(
      'UPDATE categories SET spent = spent - $1 WHERE id = $2 AND user_id = $3',
      [transaction.amount, transaction.category_id, req.user.id]
    );

    await client.query('COMMIT');

    res.json({ message: 'Transaction deleted' });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
});

// ========== EXTRA INCOME ROUTES ==========

// Get all extra income transactions
app.get('/api/extra-income', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM extra_income WHERE user_id = $1 ORDER BY date DESC',
      [req.user.id]
    );

    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Create extra income
app.post('/api/extra-income', authenticateToken, async (req, res) => {
  try {
    const { amount, description, date } = req.body;

    const result = await pool.query(
      'INSERT INTO extra_income (user_id, amount, description, date) VALUES ($1, $2, $3, $4) RETURNING *',
      [req.user.id, amount, description, date]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete extra income
app.delete('/api/extra-income/:id', authenticateToken, async (req, res) => {
  try {
    await pool.query(
      'DELETE FROM extra_income WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user.id]
    );

    res.json({ message: 'Extra income deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ========== WEEKLY BUDGET ROUTES ==========

// Get weekly budgets
app.get('/api/weekly-budgets', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM weekly_budgets WHERE user_id = $1',
      [req.user.id]
    );

    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Set weekly budget
app.post('/api/weekly-budgets', authenticateToken, async (req, res) => {
  try {
    const { week_key, budget_amount, rollover_amount } = req.body;

    const result = await pool.query(
      `INSERT INTO weekly_budgets (user_id, week_key, budget_amount, rollover_amount) 
       VALUES ($1, $2, $3, $4) 
       ON CONFLICT (user_id, week_key) 
       DO UPDATE SET budget_amount = $3, rollover_amount = $4 
       RETURNING *`,
      [req.user.id, week_key, budget_amount, rollover_amount || 0]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ========== MONTHLY SAVINGS ROUTES ==========

// Get monthly savings
app.get('/api/monthly-savings', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM monthly_savings WHERE user_id = $1 ORDER BY month',
      [req.user.id]
    );

    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Update monthly savings
app.post('/api/monthly-savings', authenticateToken, async (req, res) => {
  try {
    const { month, amount } = req.body;

    const result = await pool.query(
      `INSERT INTO monthly_savings (user_id, month, amount) 
       VALUES ($1, $2, $3) 
       ON CONFLICT (user_id, month) 
       DO UPDATE SET amount = monthly_savings.amount + $3 
       RETURNING *`,
      [req.user.id, month, amount]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Start server
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
