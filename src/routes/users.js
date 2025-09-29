const express = require('express');
const { docClient, TABLES } = require('../config/database');
const { authenticateToken, requireRole } = require('../middleware/auth');
const { validateId } = require('../middleware/validation');
const { createError } = require('../middleware/errorHandler');

const router = express.Router();

// Get all users (admin only)
router.get('/', authenticateToken, requireRole(['admin']), async (req, res, next) => {
  try {
    const { page = 1, limit = 10, role } = req.query;
    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);

    let params = {
      TableName: TABLES.USERS
    };

    if (role) {
      params.FilterExpression = '#role = :role';
      params.ExpressionAttributeNames = { '#role': 'role' };
      params.ExpressionAttributeValues = { ':role': role };
    }

    const result = await docClient.scan(params).promise();
    let users = result.Items || [];

    // Remove password hashes from response
    users = users.map(user => {
      const { password_hash, ...userWithoutPassword } = user;
      return userWithoutPassword;
    });

    // Sort by creation date (newest first)
    users.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    // Pagination
    const startIndex = (pageNum - 1) * limitNum;
    const endIndex = startIndex + limitNum;
    const paginatedUsers = users.slice(startIndex, endIndex);

    res.json({
      success: true,
      data: {
        users: paginatedUsers,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total: users.length,
          pages: Math.ceil(users.length / limitNum)
        }
      }
    });
  } catch (error) {
    next(error);
  }
});

// Get single user (admin only)
router.get('/:id', authenticateToken, requireRole(['admin']), validateId, async (req, res, next) => {
  try {
    const { id } = req.params;

    const result = await docClient.get({
      TableName: TABLES.USERS,
      Key: { id }
    }).promise();

    if (!result.Item) {
      throw createError('User not found', 404);
    }

    const { password_hash, ...userWithoutPassword } = result.Item;

    res.json({
      success: true,
      data: {
        user: userWithoutPassword
      }
    });
  } catch (error) {
    next(error);
  }
});

// Update user (admin only)
router.put('/:id', authenticateToken, requireRole(['admin']), validateId, async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, email, role } = req.body;

    // Check if user exists
    const existingUser = await docClient.get({
      TableName: TABLES.USERS,
      Key: { id }
    }).promise();

    if (!existingUser.Item) {
      throw createError('User not found', 404);
    }

    // Check if email is already taken by another user
    if (email && email !== existingUser.Item.email) {
      const emailCheck = await docClient.query({
        TableName: TABLES.USERS,
        IndexName: 'EmailIndex',
        KeyConditionExpression: 'email = :email',
        ExpressionAttributeValues: {
          ':email': email
        }
      }).promise();

      if (emailCheck.Items.length > 0 && emailCheck.Items[0].id !== id) {
        throw createError('Email is already taken', 409);
      }
    }

    // Build update expression
    const updateExpression = [];
    const expressionAttributeValues = {};
    const expressionAttributeNames = {};

    if (name) {
      updateExpression.push('#name = :name');
      expressionAttributeNames['#name'] = 'name';
      expressionAttributeValues[':name'] = name;
    }

    if (email) {
      updateExpression.push('email = :email');
      expressionAttributeValues[':email'] = email;
    }

    if (role && ['user', 'performer', 'admin'].includes(role)) {
      updateExpression.push('#role = :role');
      expressionAttributeNames['#role'] = 'role';
      expressionAttributeValues[':role'] = role;
    }

    updateExpression.push('updated_at = :updated_at');
    expressionAttributeValues[':updated_at'] = new Date().toISOString();

    const result = await docClient.update({
      TableName: TABLES.USERS,
      Key: { id },
      UpdateExpression: `SET ${updateExpression.join(', ')}`,
      ExpressionAttributeValues: expressionAttributeValues,
      ...(Object.keys(expressionAttributeNames).length > 0 && { ExpressionAttributeNames: expressionAttributeNames }),
      ReturnValues: 'ALL_NEW'
    }).promise();

    const { password_hash, ...userWithoutPassword } = result.Attributes;

    res.json({
      success: true,
      message: 'User updated successfully',
      data: {
        user: userWithoutPassword
      }
    });
  } catch (error) {
    next(error);
  }
});

// Delete user (admin only)
router.delete('/:id', authenticateToken, requireRole(['admin']), validateId, async (req, res, next) => {
  try {
    const { id } = req.params;

    // Check if user exists
    const existingUser = await docClient.get({
      TableName: TABLES.USERS,
      Key: { id }
    }).promise();

    if (!existingUser.Item) {
      throw createError('User not found', 404);
    }

    // Prevent admin from deleting themselves
    if (id === req.user.id) {
      throw createError('Cannot delete your own account', 400);
    }

    // Check if user has any bookings or events
    const [bookingsResult, eventsResult] = await Promise.all([
      docClient.query({
        TableName: TABLES.BOOKINGS,
        IndexName: 'UserIndex',
        KeyConditionExpression: 'user_id = :user_id',
        ExpressionAttributeValues: { ':user_id': id }
      }).promise(),
      docClient.query({
        TableName: TABLES.EVENTS,
        IndexName: 'PerformerIndex',
        KeyConditionExpression: 'performer_id = :performer_id',
        ExpressionAttributeValues: { ':performer_id': id }
      }).promise()
    ]);

    if (bookingsResult.Items.length > 0) {
      throw createError('Cannot delete user with existing bookings', 400);
    }

    if (eventsResult.Items.length > 0) {
      throw createError('Cannot delete user with existing events', 400);
    }

    await docClient.delete({
      TableName: TABLES.USERS,
      Key: { id }
    }).promise();

    res.json({
      success: true,
      message: 'User deleted successfully'
    });
  } catch (error) {
    next(error);
  }
});

// Get user statistics (admin only)
router.get('/stats', authenticateToken, requireRole(['admin']), async (req, res, next) => {
  try {
    const result = await docClient.scan({
      TableName: TABLES.USERS
    }).promise();

    const users = result.Items || [];

    const stats = {
      total_users: users.length,
      users_by_role: {
        admin: users.filter(user => user.role === 'admin').length,
        performer: users.filter(user => user.role === 'performer').length,
        user: users.filter(user => user.role === 'user').length
      },
      recent_registrations: users.filter(user => {
        const createdAt = new Date(user.created_at);
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
        return createdAt >= sevenDaysAgo;
      }).length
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