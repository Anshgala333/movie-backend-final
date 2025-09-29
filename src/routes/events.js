const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { docClient, TABLES } = require('../config/database');
const { authenticateToken, requireRole } = require('../middleware/auth');
const { validateCreateEvent, validateId } = require('../middleware/validation');
const { createError } = require('../middleware/errorHandler');

const router = express.Router();

// Get all events with filtering and pagination
router.get('/', authenticateToken, async (req, res, next) => {
  try {
    const { page = 1, limit = 10, area, search, date_from, date_to } = req.query;
    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);

    let params = {
      TableName: TABLES.EVENTS
    };

    // If area filter is provided, use the AreaIndex
    if (area) {
      params = {
        ...params,
        IndexName: 'AreaIndex',
        KeyConditionExpression: 'area = :area',
        ExpressionAttributeValues: {
          ':area': area
        }
      };
    }

    const result = await (area ? docClient.query(params) : docClient.scan(params)).promise();
    let events = result.Items || [];

    // Apply additional filters
    if (search) {
      const searchLower = search.toLowerCase();
      events = events.filter(event => 
        event.title.toLowerCase().includes(searchLower) ||
        event.description.toLowerCase().includes(searchLower) ||
        event.venue.toLowerCase().includes(searchLower)
      );
    }

    if (date_from) {
      events = events.filter(event => event.date >= date_from);
    }

    if (date_to) {
      events = events.filter(event => event.date <= date_to);
    }

    // Sort by date
    events.sort((a, b) => new Date(a.date) - new Date(b.date));

    // Get performer names
    const eventsWithPerformers = await Promise.all(
      events.map(async (event) => {
        try {
          const performer = await docClient.get({
            TableName: TABLES.USERS,
            Key: { id: event.performer_id }
          }).promise();
          
          return {
            ...event,
            performer_name: performer.Item ? performer.Item.name : 'Unknown Performer',
            image_url: event.image_key || 'https://images.pexels.com/photos/1763075/pexels-photo-1763075.jpeg?auto=compress&cs=tinysrgb&w=800'
          };
        } catch (error) {
          return {
            ...event,
            performer_name: 'Unknown Performer',
            image_url: 'https://images.pexels.com/photos/1763075/pexels-photo-1763075.jpeg?auto=compress&cs=tinysrgb&w=800'
          };
        }
      })
    );

    // Pagination
    const startIndex = (pageNum - 1) * limitNum;
    const endIndex = startIndex + limitNum;
    const paginatedEvents = eventsWithPerformers.slice(startIndex, endIndex);

    res.json({
      success: true,
      data: {
        events: paginatedEvents,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total: eventsWithPerformers.length,
          pages: Math.ceil(eventsWithPerformers.length / limitNum)
        }
      }
    });
  } catch (error) {
    next(error);
  }
});

// Get single event
router.get('/:id', authenticateToken, validateId, async (req, res, next) => {
  try {
    const { id } = req.params;

    const result = await docClient.get({
      TableName: TABLES.EVENTS,
      Key: { id }
    }).promise();

    if (!result.Item) {
      throw createError('Event not found', 404);
    }

    const event = result.Item;

    // Get performer info
    const performer = await docClient.get({
      TableName: TABLES.USERS,
      Key: { id: event.performer_id }
    }).promise();

    const eventWithPerformer = {
      ...event,
      performer_name: performer.Item ? performer.Item.name : 'Unknown Performer',
      image_url: event.image_key || 'https://images.pexels.com/photos/1763075/pexels-photo-1763075.jpeg?auto=compress&cs=tinysrgb&w=800'
    };

    res.json({
      success: true,
      data: {
        event: eventWithPerformer
      }
    });
  } catch (error) {
    next(error);
  }
});

// Create event (performers only)
router.post('/', authenticateToken, requireRole(['performer']), async (req, res, next) => {
  try {
    const { title, description, area, venue, date, time, price, total_tickets, image_url } = req.body;
    const performer_id = req.user.id;
    
    // Validate required fields
    if (!title || !description || !area || !venue || !date || !time || !price || !total_tickets) {
      throw createError('All required fields must be provided', 400);
    }

    // Validate data types and ranges
    const parsedPrice = parseFloat(price);
    const parsedTotalTickets = parseInt(total_tickets);

    if (isNaN(parsedPrice) || parsedPrice <= 0) {
      throw createError('Price must be a positive number', 400);
    }

    if (isNaN(parsedTotalTickets) || parsedTotalTickets <= 0) {
      throw createError('Total tickets must be a positive integer', 400);
    }

    // Validate date is in the future
    const eventDateTime = new Date(`${date}T${time}`);
    if (eventDateTime <= new Date()) {
      throw createError('Event date and time must be in the future', 400);
    }

    const eventId = uuidv4();
    const event = {
      id: eventId,
      title: title.trim(),
      description: description.trim(),
      performer_id,
      area,
      venue: venue.trim(),
      date,
      time,
      price: parsedPrice,
      total_tickets: parsedTotalTickets,
      available_tickets: parsedTotalTickets,
      image_key: image_url || 'https://images.pexels.com/photos/1763075/pexels-photo-1763075.jpeg?auto=compress&cs=tinysrgb&w=800',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    await docClient.put({
      TableName: TABLES.EVENTS,
      Item: event
    }).promise();

    const eventWithPerformer = {
      ...event,
      performer_name: req.user.name,
      image_url: event.image_key
    };

    res.status(201).json({
      success: true,
      message: 'Event created successfully',
      data: {
        event: eventWithPerformer
      }
    });
  } catch (error) {
    next(error);
  }
});

// Update event (performers only - own events)
router.put('/:id', authenticateToken, requireRole(['performer']), validateId, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { title, description, area, venue, date, time, price, total_tickets } = req.body;

    // Check if event exists and belongs to the performer
    const existingEvent = await docClient.get({
      TableName: TABLES.EVENTS,
      Key: { id }
    }).promise();

    if (!existingEvent.Item) {
      throw createError('Event not found', 404);
    }

    if (existingEvent.Item.performer_id !== req.user.id) {
      throw createError('You can only update your own events', 403);
    }

    // Build update expression
    const updateExpression = [];
    const expressionAttributeValues = {};

    if (title) {
      updateExpression.push('title = :title');
      expressionAttributeValues[':title'] = title;
    }
    if (description) {
      updateExpression.push('description = :description');
      expressionAttributeValues[':description'] = description;
    }
    if (area) {
      updateExpression.push('area = :area');
      expressionAttributeValues[':area'] = area;
    }
    if (venue) {
      updateExpression.push('venue = :venue');
      expressionAttributeValues[':venue'] = venue;
    }
    if (date) {
      updateExpression.push('#date = :date');
      expressionAttributeValues[':date'] = date;
    }
    if (time) {
      updateExpression.push('#time = :time');
      expressionAttributeValues[':time'] = time;
    }
    if (price) {
      updateExpression.push('price = :price');
      expressionAttributeValues[':price'] = parseFloat(price);
    }
    if (total_tickets) {
      const newTotal = parseInt(total_tickets);
      const soldTickets = existingEvent.Item.total_tickets - existingEvent.Item.available_tickets;
      updateExpression.push('total_tickets = :total_tickets');
      updateExpression.push('available_tickets = :available_tickets');
      expressionAttributeValues[':total_tickets'] = newTotal;
      expressionAttributeValues[':available_tickets'] = Math.max(0, newTotal - soldTickets);
    }

    updateExpression.push('updated_at = :updated_at');
    expressionAttributeValues[':updated_at'] = new Date().toISOString();

    const result = await docClient.update({
      TableName: TABLES.EVENTS,
      Key: { id },
      UpdateExpression: `SET ${updateExpression.join(', ')}`,
      ExpressionAttributeValues: expressionAttributeValues,
      ExpressionAttributeNames: {
        '#date': 'date',
        '#time': 'time'
      },
      ReturnValues: 'ALL_NEW'
    }).promise();

    const updatedEvent = {
      ...result.Attributes,
      performer_name: req.user.name,
      image_url: result.Attributes.image_key || 'https://images.pexels.com/photos/1763075/pexels-photo-1763075.jpeg?auto=compress&cs=tinysrgb&w=800'
    };

    res.json({
      success: true,
      message: 'Event updated successfully',
      data: {
        event: updatedEvent
      }
    });
  } catch (error) {
    next(error);
  }
});

// Delete event (performers only - own events)
router.delete('/:id', authenticateToken, requireRole(['performer']), validateId, async (req, res, next) => {
  try {
    const { id } = req.params;

    // Check if event exists and belongs to the performer
    const existingEvent = await docClient.get({
      TableName: TABLES.EVENTS,
      Key: { id }
    }).promise();

    if (!existingEvent.Item) {
      throw createError('Event not found', 404);
    }

    if (existingEvent.Item.performer_id !== req.user.id) {
      throw createError('You can only delete your own events', 403);
    }

    // Check if there are any bookings for this event
    const bookings = await docClient.query({
      TableName: TABLES.BOOKINGS,
      IndexName: 'EventIndex',
      KeyConditionExpression: 'event_id = :event_id',
      ExpressionAttributeValues: {
        ':event_id': id
      }
    }).promise();

    if (bookings.Items.length > 0) {
      throw createError('Cannot delete event with existing bookings', 400);
    }

    await docClient.delete({
      TableName: TABLES.EVENTS,
      Key: { id }
    }).promise();

    res.json({
      success: true,
      message: 'Event deleted successfully'
    });
  } catch (error) {
    next(error);
  }
});

// Get performer's events
router.get('/my/events', authenticateToken, requireRole(['performer']), async (req, res, next) => {
  try {
    const { page = 1, limit = 10 } = req.query;
    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);

    const result = await docClient.query({
      TableName: TABLES.EVENTS,
      IndexName: 'PerformerIndex',
      KeyConditionExpression: 'performer_id = :performer_id',
      ExpressionAttributeValues: {
        ':performer_id': req.user.id
      }
    }).promise();

    const events = result.Items || [];

    // Sort by creation date (newest first)
    events.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    // Add performer name and image URL
    const eventsWithDetails = events.map(event => ({
      ...event,
      performer_name: req.user.name,
      image_url: event.image_key || 'https://images.pexels.com/photos/1763075/pexels-photo-1763075.jpeg?auto=compress&cs=tinysrgb&w=800'
    }));

    // Pagination
    const startIndex = (pageNum - 1) * limitNum;
    const endIndex = startIndex + limitNum;
    const paginatedEvents = eventsWithDetails.slice(startIndex, endIndex);

    res.json({
      success: true,
      data: {
        events: paginatedEvents,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total: events.length,
          pages: Math.ceil(events.length / limitNum)
        }
      }
    });
  } catch (error) {
    next(error);
  }
});

// Get areas
router.get('/areas', async (req, res, next) => {
  try {
    // Return predefined areas
    const areas = [
      { id: 'area-1', name: 'Mumbai' },
      { id: 'area-2', name: 'Pune' },
      { id: 'area-3', name: 'Delhi' },
      { id: 'area-4', name: 'Bengaluru' },
      { id: 'area-5', name: 'Hyderabad' },
      { id: 'area-6', name: 'Indore' }
    ];

    res.json({
      success: true,
      data: {
        areas
      }
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;