# Software-Engineering-Project
Members: Rehmeen Ali, Amna hussain 30826, Ayesha 
FoodBridge — connects restaurants, bakeries, and mess canteens with surplus food to nearby NGOs, hostels, and student welfare groups for same-day pickup, cutting food waste in real time.
## Live Demo
- Frontend (Vercel): https://foodbridge-frontend-iota.vercel.app
- Backend API (Render): https://food-bridge-m684.onrender.com
- Database: Neon (PostgreSQL)

Note: the backend is on Render's free plan, so the first request after inactivity can take about 50 seconds.

## Local Setup
1. Clone the repo.
2. In `foodbridge-backend`, run `npm install`.
3. Create a `.env` file with `DATABASE_URL`, `JWT_SECRET` and `NODE_ENV`.
4. Run the SQL files in order: schema.sql, schema-location.sql, schema-food_listings.sql, schema-photo.sql, schema-images.sql, schema-claims.sql.
5. Start the server with `node src/server.js`.
6. Open the files in `frontend/` and set `API_URL` in `config.js` (use `http://localhost:5000` locally).
