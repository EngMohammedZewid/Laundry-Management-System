# Deployment Guide

## Production Deployment Checklist

### 1. Environment Variables

Create a `.env.production` file with:

```bash
# Database
DATABASE_URL=postgresql://username:password@hostname:5432/database_name

# Security
JWT_SECRET=generate-a-strong-random-secret-key-minimum-32-characters
NODE_ENV=production

# Optional: External Services
# SMTP_HOST=smtp.example.com
# SMTP_PORT=587
# SMTP_USER=your-email@example.com
# SMTP_PASSWORD=your-password
```

**Important Security Notes:**
- Generate a strong JWT_SECRET (minimum 32 characters)
- Never commit `.env` files to version control
- Use environment-specific secrets management
- Enable SSL/TLS for database connections in production

### 2. Database Setup

#### Option A: Managed PostgreSQL (Recommended)
- Use services like AWS RDS, DigitalOcean Managed Databases, or Supabase
- Ensure SSL connections are enabled
- Set up automated backups
- Configure appropriate instance size (minimum 2GB RAM for production)

#### Option B: Self-Hosted PostgreSQL
```bash
# Install PostgreSQL 12+
sudo apt update
sudo apt install postgresql postgresql-contrib

# Create database
sudo -u postgres createdb laundry_db

# Create user
sudo -u postgres psql
CREATE USER laundry_user WITH PASSWORD 'strong_password';
GRANT ALL PRIVILEGES ON DATABASE laundry_db TO laundry_user;
```

### 3. Database Migration

```bash
# Push schema to production database
npx drizzle-kit push

# Seed initial data (run once)
npx tsx src/db/seed.ts
```

### 4. Build Application

```bash
# Install dependencies
npm ci --production=false

# Build Next.js application
npm run build

# Verify build
npm run start
```

### 5. Deployment Platforms

#### Vercel (Easiest)
1. Connect your GitHub repository to Vercel
2. Configure environment variables in Vercel dashboard
3. Deploy automatically on push to main branch

#### Docker (Flexible)
```dockerfile
# Dockerfile
FROM node:18-alpine AS base

WORKDIR /app
COPY package*.json ./
RUN npm ci --production=false

COPY . .
RUN npm run build

ENV NODE_ENV=production
EXPOSE 3000

CMD ["npm", "start"]
```

```bash
# Build and run
docker build -t laundry-management .
docker run -p 3000:3000 --env-file .env.production laundry-management
```

#### VPS (Traditional)
```bash
# Install Node.js
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt-get install -y nodejs

# Clone repository
git clone <your-repo-url> /var/www/laundry-management
cd /var/www/laundry-management

# Install dependencies and build
npm ci
npm run build

# Install PM2 for process management
npm install -g pm2

# Start application
pm2 start npm --name "laundry-management" -- start
pm2 save
pm2 startup
```

### 6. Reverse Proxy (Nginx)

```nginx
# /etc/nginx/sites-available/laundry-management
server {
    listen 80;
    server_name your-domain.com;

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

```bash
# Enable site
sudo ln -s /etc/nginx/sites-available/laundry-management /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

### 7. SSL Certificate (Let's Encrypt)

```bash
# Install Certbot
sudo apt install certbot python3-certbot-nginx

# Obtain certificate
sudo certbot --nginx -d your-domain.com

# Auto-renewal is configured automatically
```

### 8. Post-Deployment

#### Health Check
```bash
# Verify application is running
curl https://your-domain.com/api/health
```

#### Create Admin User
```bash
# If not using seed script, create admin manually via psql
psql $DATABASE_URL -c "INSERT INTO users (username, password, full_name, role, is_active) VALUES ('admin', 'hashed_password', 'Administrator', 'admin', true);"
```

#### Monitor Logs
```bash
# PM2
pm2 logs laundry-management

# Docker
docker logs -f <container-id>

# Vercel
Check deployment logs in dashboard
```

### 9. Backup Strategy

```bash
# Daily database backup script
#!/bin/bash
DATE=$(date +%Y%m%d_%H%M%S)
BACKUP_DIR="/backups/laundry-db"
pg_dump $DATABASE_URL | gzip > $BACKUP_DIR/backup_$DATE.sql.gz

# Keep only last 30 days
find $BACKUP_DIR -name "backup_*.sql.gz" -mtime +30 -delete
```

### 10. Security Hardening

- [ ] Enable HTTPS only (redirect HTTP to HTTPS)
- [ ] Set secure headers (HSTS, CSP, X-Frame-Options)
- [ ] Configure rate limiting
- [ ] Enable database connection pooling
- [ ] Set up firewall rules (allow only 80, 443, 22)
- [ ] Regular security updates
- [ ] Monitor failed login attempts
- [ ] Implement IP whitelisting for admin panel (optional)

### 11. Performance Optimization

```bash
# Enable Gzip compression in Nginx
gzip on;
gzip_types text/plain text/css application/json application/javascript;

# Cache static assets
location /_next/static {
    alias /var/www/laundry-management/.next/static;
    expires 1y;
    access_log off;
}
```

### 12. Monitoring

- Set up application monitoring (e.g., Sentry for error tracking)
- Configure uptime monitoring (e.g., UptimeRobot)
- Set up database monitoring and alerts
- Monitor disk space, memory, and CPU usage

### 13. Scaling Considerations

For high-traffic scenarios:
- Use a CDN for static assets
- Enable Redis for session storage
- Set up database read replicas
- Use load balancer for multiple app instances
- Implement caching layer (Redis/Memcached)

## Troubleshooting

### Application won't start
```bash
# Check logs
pm2 logs laundry-management

# Common issues:
# 1. DATABASE_URL not set
# 2. Port already in use
# 3. Missing dependencies
```

### Database connection issues
```bash
# Test connection
psql $DATABASE_URL -c "SELECT 1"

# Common issues:
# 1. Firewall blocking port 5432
# 2. SSL required but not configured
# 3. Wrong credentials
```

### Performance issues
```bash
# Check database queries
# Enable query logging in PostgreSQL
# Monitor slow queries
# Add appropriate indexes
```

## Maintenance

### Regular Tasks
- [ ] Weekly: Review error logs
- [ ] Weekly: Check disk space
- [ ] Monthly: Update dependencies
- [ ] Monthly: Review user access
- [ ] Quarterly: Security audit
- [ ] Quarterly: Database optimization

### Updates
```bash
# Pull latest changes
git pull origin main

# Install new dependencies
npm ci

# Rebuild application
npm run build

# Restart with zero downtime
pm2 reload laundry-management
```

---

**For production support, ensure you have:**
- Database backups configured
- Error monitoring in place
- Access to server logs
- Documentation of customizations
