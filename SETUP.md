# Budget Buddy Full-Stack Setup Guide

## Prerequisites
- Node.js installed (v16 or higher)
- A Railway account (https://railway.app)
- A Google Cloud account (for OAuth)

## Part 1: Database Setup on Railway

1. **Create Railway Account**
   - Go to https://railway.app
   - Sign up with GitHub (recommended)

2. **Create New Project**
   - Click "New Project"
   - Select "Provision PostgreSQL"
   - Railway will create a PostgreSQL database for you

3. **Get Database Connection String**
   - Click on your PostgreSQL service
   - Go to "Variables" tab
   - Copy the `DATABASE_URL` value
   - It looks like: `postgresql://user:pass@host:port/dbname`

4. **Initialize Database Schema**
   - In Railway, click on your PostgreSQL service
   - Go to "Data" tab
   - Click "Query"
   - Copy and paste the contents of `schema.sql`
   - Click "Run Query"

## Part 2: Google OAuth Setup

1. **Go to Google Cloud Console**
   - Visit https://console.cloud.google.com

2. **Create a New Project**
   - Click "Select a project" dropdown
   - Click "New Project"
   - Name it "Budget Buddy"
   - Click "Create"

3. **Enable Google+ API**
   - In the sidebar, go to "APIs & Services" > "Library"
   - Search for "Google+ API"
   - Click it and press "Enable"

4. **Create OAuth Credentials**
   - Go to "APIs & Services" > "Credentials"
   - Click "Create Credentials" > "OAuth client ID"
   - Choose "Web application"
   - Name it "Budget Buddy Web"
   
5. **Configure OAuth**
   - **Authorized JavaScript origins:**
     - `http://localhost:3001` (for local dev)
     - `https://your-railway-backend-url.up.railway.app` (add after deployment)
   
   - **Authorized redirect URIs:**
     - `http://localhost:3001/auth/google/callback` (for local dev)
     - `https://your-railway-backend-url.up.railway.app/auth/google/callback` (add after deployment)
   
   - Click "Create"
   - **SAVE** your Client ID and Client Secret!

## Part 3: Deploy Backend to Railway

1. **Create Backend Service**
   - In your Railway project, click "New"
   - Select "Empty Service"
   - Name it "backend"

2. **Connect to GitHub** (Recommended)
   - Push your backend folder to a GitHub repo
   - In Railway, click your backend service
   - Click "Settings" > "Connect Repo"
   - Select your repo and the `backend` folder

   OR

   **Deploy from Local** (Alternative)
   - Install Railway CLI: `npm install -g @railway/cli`
   - In your backend folder, run: `railway login`
   - Run: `railway link`
   - Select your project
   - Run: `railway up`

3. **Set Environment Variables**
   - In Railway, click your backend service
   - Go to "Variables" tab
   - Add these variables:
   
   ```
   DATABASE_URL = <copy from your PostgreSQL service>
   JWT_SECRET = <generate a random string, e.g., use: https://randomkeygen.com/>
   SESSION_SECRET = <generate another random string>
   GOOGLE_CLIENT_ID = <from Google Cloud Console>
   GOOGLE_CLIENT_SECRET = <from Google Cloud Console>
   FRONTEND_URL = http://localhost:5173
   NODE_ENV = production
   ```

4. **Get Your Backend URL**
   - In Railway, click your backend service
   - Go to "Settings" > "Networking"
   - Click "Generate Domain"
   - Copy this URL (e.g., `https://budget-buddy-production.up.railway.app`)

5. **Update Google OAuth with Production URL**
   - Go back to Google Cloud Console
   - Edit your OAuth client
   - Add your Railway backend URL to:
     - Authorized JavaScript origins
     - Authorized redirect URIs (with `/auth/google/callback`)

## Part 4: Test the Backend

1. **Check Health Endpoint**
   - Visit: `https://your-backend-url.up.railway.app/health`
   - Should see: `{"status": "ok"}`

2. **Test Registration**
   - Use Postman or curl:
   ```bash
   curl -X POST https://your-backend-url.up.railway.app/auth/register \
     -H "Content-Type: application/json" \
     -d '{"email":"test@example.com","password":"password123","name":"Test User"}'
   ```
   - Should return a token and user object

## Part 5: Update Frontend

Now we need to update your React app to use the backend instead of localStorage.

The frontend changes will be provided in the next file!

## Troubleshooting

### Database Connection Issues
- Make sure DATABASE_URL is correct
- Check PostgreSQL service is running in Railway
- Verify schema.sql was executed successfully

### Google OAuth Not Working
- Double-check redirect URIs match exactly
- Make sure Google+ API is enabled
- Verify CLIENT_ID and CLIENT_SECRET are correct

### CORS Errors
- Make sure FRONTEND_URL is set correctly in Railway variables
- Check the backend is using the correct origin in cors() configuration

## Local Development

To run backend locally:

1. Create `.env` file (copy from `.env.example`)
2. Fill in your values
3. Run: `npm install`
4. Run: `npm run dev`
5. Backend will be at: `http://localhost:3001`

## Need Help?

Common errors and solutions:
- "jwt malformed" → JWT_SECRET not set
- "relation does not exist" → Database schema not created
- "CORS error" → FRONTEND_URL mismatch
- "Invalid OAuth" → Google credentials incorrect
