const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { docClient, TABLES } = require('../config/database');
const { authenticateToken, requireRole } = require('../middleware/auth');
const { validateCreateBooking, validateId } = require('../middleware/validation');
const { createError } = require('../middleware/errorHandler');

const router = express.Router();

// Create booking
router.post('/', authenticateToken, validateCreateBooking, async (req, res, next) => {
  try {
    const { event_id, quantity } = req.body;
    const user_id = req.user.id;

    // Get event details
    const eventResult = await docClient.get({
      TableName: TABLES.EVENTS,
      Key: { id: event_id }
    }).promise();

    if (!eventResult.Item) {
      throw createError('Event not found', 404);
    }

    const event = eventResult.Item;

    // Check if enough tickets are available
    if (event.available_tickets < quantity) {
      throw createError('Not enough tickets available', 400);
    }

    // Check if event date is in the future
    const eventDateTime = new Date(`${event.date}T${event.time}`);
    if (eventDateTime <= new Date()) {
      throw createError('Cannot book tickets for past events', 400);
    }

    const bookingId = uuidv4();
    const totalAmount = event.price * quantity;

    // Create booking
    const booking = {
      id: bookingId,
      user_id,
      event_id,
      quantity,
      total_amount: totalAmount,
      booking_date: new Date().toISOString(),
      status: 'confirmed',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    // Use transaction to ensure atomicity
    const transactParams = {
      TransactItems: [
        {
          Put: {
            TableName: TABLES.BOOKINGS,
            Item: booking
          }
        },
        {
          Update: {
            TableName: TABLES.EVENTS,
            Key: { id: event_id },
            UpdateExpression: 'SET available_tickets = available_tickets - :quantity, updated_at = :updated_at',
            ConditionExpression: 'available_tickets >= :quantity',
            ExpressionAttributeValues: {
              ':quantity': quantity,
              ':updated_at': new Date().toISOString()
            }
          }
        }
      ]
    };

    await docClient.transactWrite(transactParams).promise();

    // Get booking details with event and user info
    const bookingWithDetails = {
      ...booking,
      user_name: req.user.name,
      user_email: req.user.email,
      event_title: event.title
    };

    res.status(201).json({
      success: true,
      message: 'Booking created successfully',
      data: {
        booking: bookingWithDetails
      }
    });
  } catch (error) {
    if (error.code === 'TransactionCanceledException') {
      throw createError('Not enough tickets available', 400);
    }
    next(error);
  }
});

// Get user's bookings
router.get('/my', authenticateToken, async (req, res, next) => {
  try {
    const { page = 1, limit = 10, status } = req.query;
    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);

    let params = {
      TableName: TABLES.BOOKINGS,
      IndexName: 'UserIndex',
      KeyConditionExpression: 'user_id = :user_id',
      ExpressionAttributeValues: {
        ':user_id': req.user.id
      }
    };

    if (status) {
      params.FilterExpression = '#status = :status';
      params.ExpressionAttributeNames = { '#status': 'status' };
      params.ExpressionAttributeValues[':status'] = status;
    }

    const result = await docClient.query(params).promise();
    let bookings = result.Items || [];

    // Get event details for each booking
    const bookingsWithDetails = await Promise.all(
      bookings.map(async (booking) => {
        try {
          const eventResult = await docClient.get({
            TableName: TABLES.EVENTS,
            Key: { id: booking.event_id }
          }).promise();

          return {
            ...booking,
            user_name: req.user.name,
            user_email: req.user.email,
            event_title: eventResult.Item ? eventResult.Item.title : 'Unknown Event'
          };
        } catch (error) {
          return {
            ...booking,
            user_name: req.user.name,
            user_email: req.user.email,
            event_title: 'Unknown Event'
          };
        }
      })
    );

    // Sort by booking date (newest first)
    bookingsWithDetails.sort((a, b) => new Date(b.booking_date) - new Date(a.booking_date));

    // Pagination
    const startIndex = (pageNum - 1) * limitNum;
    const endIndex = startIndex + limitNum;
    const paginatedBookings = bookingsWithDetails.slice(startIndex, endIndex);

    res.json({
      success: true,
      data: {
        bookings: paginatedBookings,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total: bookingsWithDetails.length,
          pages: Math.ceil(bookingsWithDetails.length / limitNum)
        }
      }
    });
  } catch (error) {
    next(error);
  }
});

// Get all bookings (admin only)
router.get('/', authenticateToken, requireRole(['admin']), async (req, res, next) => {
  try {
    const { page = 1, limit = 10, status, event_id } = req.query;
    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);

    let params = {
      TableName: TABLES.BOOKINGS
    };

    // If event_id is provided, use EventIndex
    if (event_id) {
      params = {
        ...params,
        IndexName: 'EventIndex',
        KeyConditionExpression: 'event_id = :event_id',
        ExpressionAttributeValues: {
          ':event_id': event_id
        }
      };
    }

    if (status) {
      if (params.FilterExpression) {
        params.FilterExpression += ' AND #status = :status';
      } else {
        params.FilterExpression = '#status = :status';
      }
      params.ExpressionAttributeNames = { ...params.ExpressionAttributeNames, '#status': 'status' };
      params.ExpressionAttributeValues = { ...params.ExpressionAttributeValues, ':status': status };
    }

    const result = await (event_id ? docClient.query(params) : docClient.scan(params)).promise();
    let bookings = result.Items || [];

    // Get user and event details for each booking
    const bookingsWithDetails = await Promise.all(
      bookings.map(async (booking) => {
        try {
          const [userResult, eventResult] = await Promise.all([
            docClient.get({
              TableName: TABLES.USERS,
              Key: { id: booking.user_id }
            }).promise(),
            docClient.get({
              TableName: TABLES.EVENTS,
              Key: { id: booking.event_id }
            }).promise()
          ]);

          return {
            ...booking,
            user_name: userResult.Item ? userResult.Item.name : 'Unknown User',
            user_email: userResult.Item ? userResult.Item.email : 'Unknown Email',
            event_title: eventResult.Item ? eventResult.Item.title : 'Unknown Event'
          };
        } catch (error) {
          return {
            ...booking,
            user_name: 'Unknown User',
            user_email: 'Unknown Email',
            event_title: 'Unknown Event'
          };
        }
      })
    );

    // Sort by booking date (newest first)
    bookingsWithDetails.sort((a, b) => new Date(b.booking_date) - new Date(a.booking_date));

    // Pagination
    const startIndex = (pageNum - 1) * limitNum;
    const endIndex = startIndex + limitNum;
    const paginatedBookings = bookingsWithDetails.slice(startIndex, endIndex);

    res.json({
      success: true,
      data: {
        bookings: paginatedBookings,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total: bookingsWithDetails.length,
          pages: Math.ceil(bookingsWithDetails.length / limitNum)
        }
      }
    });
  } catch (error) {
    next(error);
  }
});

// Get single booking
router.get('/:id', authenticateToken, validateId, async (req, res, next) => {
  try {
    const { id } = req.params;

    const result = await docClient.get({
      TableName: TABLES.BOOKINGS,
      Key: { id }
    }).promise();

    if (!result.Item) {
      throw createError('Booking not found', 404);
    }

    const booking = result.Item;

    // Check if user can access this booking
    if (req.user.role !== 'admin' && booking.user_id !== req.user.id) {
      throw createError('Access denied', 403);
    }

    // Get user and event details
    const [userResult, eventResult] = await Promise.all([
      docClient.get({
        TableName: TABLES.USERS,
        Key: { id: booking.user_id }
      }).promise(),
      docClient.get({
        TableName: TABLES.EVENTS,
        Key: { id: booking.event_id }
      }).promise()
    ]);

    const bookingWithDetails = {
      ...booking,
      user_name: userResult.Item ? userResult.Item.name : 'Unknown User',
      user_email: userResult.Item ? userResult.Item.email : 'Unknown Email',
      event_title: eventResult.Item ? eventResult.Item.title : 'Unknown Event'
    };

    res.json({
      success: true,
      data: {
        booking: bookingWithDetails
      }
    });
  } catch (error) {
    next(error);
  }
});

// Cancel booking
router.patch('/:id/cancel', authenticateToken, validateId, async (req, res, next) => {
  try {
    const { id } = req.params;

    const result = await docClient.get({
      TableName: TABLES.BOOKINGS,
      Key: { id }
    }).promise();

    if (!result.Item) {
      throw createError('Booking not found', 404);
    }

    const booking = result.Item;

    // Check if user can cancel this booking
    if (req.user.role !== 'admin' && booking.user_id !== req.user.id) {
      throw createError('Access denied', 403);
    }

    if (booking.status === 'cancelled') {
      throw createError('Booking is already cancelled', 400);
    }

    // Get event details to check if cancellation is allowed
    const eventResult = await docClient.get({
      TableName: TABLES.EVENTS,
      Key: { id: booking.event_id }
    }).promise();

    if (eventResult.Item) {
      const eventDateTime = new Date(`${eventResult.Item.date}T${eventResult.Item.time}`);
      const now = new Date();
      const hoursUntilEvent = (eventDateTime - now) / (1000 * 60 * 60);

      if (hoursUntilEvent < 24) {
        throw createError('Cannot cancel booking less than 24 hours before the event', 400);
      }
    }

    // Use transaction to update booking status and restore tickets
    const transactParams = {
      TransactItems: [
        {
          Update: {
            TableName: TABLES.BOOKINGS,
            Key: { id },
            UpdateExpression: 'SET #status = :status, updated_at = :updated_at',
            ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: {
              ':status': 'cancelled',
              ':updated_at': new Date().toISOString()
            }
          }
        },
        {
          Update: {
            TableName: TABLES.EVENTS,
            Key: { id: booking.event_id },
            UpdateExpression: 'SET available_tickets = available_tickets + :quantity, updated_at = :updated_at',
            ExpressionAttributeValues: {
              ':quantity': booking.quantity,
              ':updated_at': new Date().toISOString()
            }
          }
        }
      ]
    };

    await docClient.transactWrite(transactParams).promise();

    res.json({
      success: true,
      message: 'Booking cancelled successfully'
    });
  } catch (error) {
    next(error);
  }
});

// Get booking statistics (admin only)
router.get('/stats/summary', authenticateToken, requireRole(['admin']), async (req, res, next) => {
  try {
    const { date_from, date_to } = req.query;

    let params = {
      TableName: TABLES.BOOKINGS,
      FilterExpression: '#status = :status',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: { ':status': 'confirmed' }
    };

    if (date_from || date_to) {
      let dateFilter = '';
      if (date_from) {
        dateFilter += 'booking_date >= :date_from';
        params.ExpressionAttributeValues[':date_from'] = date_from;
      }
      if (date_to) {
        if (dateFilter) dateFilter += ' AND ';
        dateFilter += 'booking_date <= :date_to';
        params.ExpressionAttributeValues[':date_to'] = date_to;
      }
      params.FilterExpression += ` AND ${dateFilter}`;
    }

    const result = await docClient.scan(params).promise();
    const bookings = result.Items || [];

    const stats = {
      total_bookings: bookings.length,
      total_revenue: bookings.reduce((sum, booking) => sum + booking.total_amount, 0),
      total_tickets_sold: bookings.reduce((sum, booking) => sum + booking.quantity, 0),
      average_booking_value: bookings.length > 0 ? bookings.reduce((sum, booking) => sum + booking.total_amount, 0) / bookings.length : 0
    };

    res.json({
      success: true,
      data: {
        stats
      }
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;