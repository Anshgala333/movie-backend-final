# Event Booking Platform Backend

A Node.js backend API for an event booking platform using Express.js and AWS DynamoDB.

## Features

- **Authentication & Authorization**: JWT-based auth with role-based access control
- **User Management**: Registration, login, profile management
- **Event Management**: CRUD operations for events with performer restrictions
- **Booking System**: Ticket booking with inventory management
- **File Upload**: Image upload support (mock implementation)
- **Admin Dashboard**: Statistics and user management
- **Data Validation**: Input validation and sanitization
- **Error Handling**: Comprehensive error handling middleware
- **Security**: Rate limiting, CORS, helmet security headers

## Tech Stack

- **Runtime**: Node.js
- **Framework**: Express.js
- **Database**: AWS DynamoDB
- **Authentication**: JWT (JSON Web Tokens)
- **File Upload**: Multer
- **Validation**: Express Validator
- **Security**: Helmet, CORS, Rate Limiting

## Installation

1. Install dependencies:
```bash
npm install
```

2. Copy environment variables:
```bash
cp .env.example .env
```

3. Update the `.env` file with your AWS credentials and configuration.

4. Start the development server:
```bash
npm run dev
```

## Environment Variables

```env
# Server Configuration
PORT=5000
NODE_ENV=development

# JWT Configuration
JWT_SECRET=your-super-secret-jwt-key-here
JWT_EXPIRES_IN=7d

# AWS Configuration
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=your-aws-access-key-id
AWS_SECRET_ACCESS_KEY=your-aws-secret-access-key

# DynamoDB Configuration
DYNAMODB_ENDPOINT=https://dynamodb.us-east-1.amazonaws.com
DYNAMODB_TABLE_PREFIX=eventbooking

# S3 Configuration
S3_BUCKET_NAME=your-s3-bucket-name
S3_REGION=us-east-1

# CORS Configuration
FRONTEND_URL=http://localhost:5173
```

## API Endpoints

### Authentication
- `POST /api/auth/register` - Register new user
- `POST /api/auth/login` - User login
- `GET /api/auth/profile` - Get user profile
- `PUT /api/auth/profile` - Update user profile

### Events
- `GET /api/events` - Get all events (with filtering)
- `GET /api/events/:id` - Get single event
- `POST /api/events` - Create event (performers only)
- `PUT /api/events/:id` - Update event (performers only)
- `DELETE /api/events/:id` - Delete event (performers only)
- `GET /api/events/my/events` - Get performer's events
- `GET /api/events/areas` - Get available areas

### Bookings
- `POST /api/bookings` - Create booking
- `GET /api/bookings/my` - Get user's bookings
- `GET /api/bookings` - Get all bookings (admin only)
- `GET /api/bookings/:id` - Get single booking
- `PATCH /api/bookings/:id/cancel` - Cancel booking
- `GET /api/bookings/stats/summary` - Get booking statistics (admin only)

### Users (Admin only)
- `GET /api/users` - Get all users
- `GET /api/users/:id` - Get single user
- `PUT /api/users/:id` - Update user
- `DELETE /api/users/:id` - Delete user
- `GET /api/users/stats` - Get user statistics

### File Upload
- `POST /api/upload/single` - Upload single file
- `POST /api/upload/multiple` - Upload multiple files

## Database Schema

### Users Table
- `id` (String, Primary Key)
- `name` (String)
- `email` (String, GSI)
- `password_hash` (String)
- `role` (String: 'user', 'performer', 'admin')
- `created_at` (String)
- `updated_at` (String)

### Events Table
- `id` (String, Primary Key)
- `title` (String)
- `description` (String)
- `performer_id` (String, GSI)
- `area` (String, GSI)
- `venue` (String)
- `date` (String, GSI)
- `time` (String)
- `price` (Number)
- `total_tickets` (Number)
- `available_tickets` (Number)
- `image_key` (String)
- `created_at` (String)
- `updated_at` (String)

### Bookings Table
- `id` (String, Primary Key)
- `user_id` (String, GSI)
- `event_id` (String, GSI)
- `quantity` (Number)
- `total_amount` (Number)
- `booking_date` (String)
- `status` (String: 'confirmed', 'cancelled')
- `created_at` (String)
- `updated_at` (String)

### Areas Table
- `id` (String, Primary Key)
- `name` (String)
- `image` (String)

## Default Users

The system creates a default admin user:
- **Email**: admin@eventbooker.com
- **Password**: password
- **Role**: admin

## Development

1. Start the development server:
```bash
npm run dev
```

2. The API will be available at `http://localhost:5000`

3. Health check endpoint: `GET /health`

## Production Deployment

1. Set `NODE_ENV=production` in your environment
2. Configure proper AWS credentials
3. Set up DynamoDB tables in your AWS account
4. Configure S3 bucket for file uploads
5. Use a process manager like PM2 for production

## Security Features

- JWT-based authentication
- Password hashing with bcrypt
- Rate limiting (100 requests per 15 minutes)
- CORS protection
- Helmet security headers
- Input validation and sanitization
- Role-based access control

## Error Handling

The API uses consistent error response format:
```json
{
  "success": false,
  "message": "Error description",
  "errors": [] // Optional validation errors
}
```

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests if applicable
5. Submit a pull request