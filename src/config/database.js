const AWS = require('aws-sdk');
const bcrypt = require('bcryptjs');

// Configure AWS
AWS.config.update({
  region: process.env.AWS_REGION || 'us-east-1',
  accessKeyId: process.env.AWS_ACCESS_KEY_ID,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
});

// Create DynamoDB instance
const dynamodb = new AWS.DynamoDB({
  region: process.env.AWS_REGION || 'us-east-1'
});

const docClient = new AWS.DynamoDB.DocumentClient({
  region: process.env.AWS_REGION || 'us-east-1'
});

const TABLE_PREFIX = process.env.DYNAMODB_TABLE_PREFIX || 'eventbooking';

const TABLES = {
  USERS: `${TABLE_PREFIX}_users`,
  EVENTS: `${TABLE_PREFIX}_events`,
  BOOKINGS: `${TABLE_PREFIX}_bookings`,
  AREAS: `${TABLE_PREFIX}_areas`
};

// Table schemas
const tableSchemas = {
  [TABLES.USERS]: {
    TableName: TABLES.USERS,
    KeySchema: [{ AttributeName: 'id', KeyType: 'HASH' }],
    AttributeDefinitions: [
      { AttributeName: 'id', AttributeType: 'S' },
      { AttributeName: 'email', AttributeType: 'S' }
    ],
    GlobalSecondaryIndexes: [
      {
        IndexName: 'EmailIndex',
        KeySchema: [{ AttributeName: 'email', KeyType: 'HASH' }],
        Projection: { ProjectionType: 'ALL' },
        ProvisionedThroughput: {
          ReadCapacityUnits: 5,
          WriteCapacityUnits: 5
        }
      }
    ],
    ProvisionedThroughput: {
      ReadCapacityUnits: 5,
      WriteCapacityUnits: 5
    }
  },
  [TABLES.EVENTS]: {
    TableName: TABLES.EVENTS,
    KeySchema: [{ AttributeName: 'id', KeyType: 'HASH' }],
    AttributeDefinitions: [
      { AttributeName: 'id', AttributeType: 'S' },
      { AttributeName: 'performer_id', AttributeType: 'S' },
      { AttributeName: 'area', AttributeType: 'S' },
      { AttributeName: 'date', AttributeType: 'S' }
    ],
    GlobalSecondaryIndexes: [
      {
        IndexName: 'PerformerIndex',
        KeySchema: [{ AttributeName: 'performer_id', KeyType: 'HASH' }],
        Projection: { ProjectionType: 'ALL' },
        ProvisionedThroughput: {
          ReadCapacityUnits: 5,
          WriteCapacityUnits: 5
        }
      },
      {
        IndexName: 'AreaIndex',
        KeySchema: [{ AttributeName: 'area', KeyType: 'HASH' }],
        Projection: { ProjectionType: 'ALL' },
        ProvisionedThroughput: {
          ReadCapacityUnits: 5,
          WriteCapacityUnits: 5
        }
      },
      {
        IndexName: 'DateIndex',
        KeySchema: [{ AttributeName: 'date', KeyType: 'HASH' }],
        Projection: { ProjectionType: 'ALL' },
        ProvisionedThroughput: {
          ReadCapacityUnits: 5,
          WriteCapacityUnits: 5
        }
      }
    ],
    ProvisionedThroughput: {
      ReadCapacityUnits: 5,
      WriteCapacityUnits: 5
    }
  },
  [TABLES.BOOKINGS]: {
    TableName: TABLES.BOOKINGS,
    KeySchema: [{ AttributeName: 'id', KeyType: 'HASH' }],
    AttributeDefinitions: [
      { AttributeName: 'id', AttributeType: 'S' },
      { AttributeName: 'user_id', AttributeType: 'S' },
      { AttributeName: 'event_id', AttributeType: 'S' }
    ],
    GlobalSecondaryIndexes: [
      {
        IndexName: 'UserIndex',
        KeySchema: [{ AttributeName: 'user_id', KeyType: 'HASH' }],
        Projection: { ProjectionType: 'ALL' },
        ProvisionedThroughput: {
          ReadCapacityUnits: 5,
          WriteCapacityUnits: 5
        }
      },
      {
        IndexName: 'EventIndex',
        KeySchema: [{ AttributeName: 'event_id', KeyType: 'HASH' }],
        Projection: { ProjectionType: 'ALL' },
        ProvisionedThroughput: {
          ReadCapacityUnits: 5,
          WriteCapacityUnits: 5
        }
      }
    ],
    ProvisionedThroughput: {
      ReadCapacityUnits: 5,
      WriteCapacityUnits: 5
    }
  },
  [TABLES.AREAS]: {
    TableName: TABLES.AREAS,
    KeySchema: [{ AttributeName: 'id', KeyType: 'HASH' }],
    AttributeDefinitions: [{ AttributeName: 'id', AttributeType: 'S' }],
    ProvisionedThroughput: {
      ReadCapacityUnits: 5,
      WriteCapacityUnits: 5
    }
  }
};

// Initialize tables
const initializeTables = async () => {
  try {
    console.log('Initializing DynamoDB tables...');

    for (const [tableName, schema] of Object.entries(tableSchemas)) {
      try {
        // Check if table exists
        await dynamodb.describeTable({ TableName: tableName }).promise();
        console.log(`Table ${tableName} already exists`);
      } catch (error) {
        if (error.code === 'ResourceNotFoundException') {
          // Table doesn't exist, create it
          console.log(`Creating table ${tableName}...`);
          await dynamodb.createTable(schema).promise();

          // Wait for table to be active
          await dynamodb.waitFor('tableExists', { TableName: tableName }).promise();
          console.log(`Table ${tableName} created successfully`);
        } else {
          throw error;
        }
      }
    }

    // Insert default data
    await insertDefaultData();

    console.log('All tables initialized successfully');
  } catch (error) {
    console.error('Error initializing tables:', error);
    throw error;
  }
};

// Insert default data
const insertDefaultData = async () => {
  try {
    // Insert default areas
    const areas = [
      { id: 'area-1', name: 'Mumbai', image: 'https://images.pexels.com/photos/789750/pexels-photo-789750.jpeg?auto=compress&cs=tinysrgb&w=800' },
      { id: 'area-2', name: 'Pune', image: 'https://images.pexels.com/photos/1024248/pexels-photo-1024248.jpeg?auto=compress&cs=tinysrgb&w=800' },
      { id: 'area-3', name: 'Delhi', image: 'https://images.pexels.com/photos/789750/pexels-photo-789750.jpeg?auto=compress&cs=tinysrgb&w=800' },
      { id: 'area-4', name: 'Bengaluru', image: 'https://images.pexels.com/photos/1024248/pexels-photo-1024248.jpeg?auto=compress&cs=tinysrgb&w=800' },
      { id: 'area-5', name: 'Hyderabad', image: 'https://images.pexels.com/photos/789750/pexels-photo-789750.jpeg?auto=compress&cs=tinysrgb&w=800' },
      { id: 'area-6', name: 'Indore', image: 'https://images.pexels.com/photos/1024248/pexels-photo-1024248.jpeg?auto=compress&cs=tinysrgb&w=800' }
    ];

    for (const area of areas) {
      try {
        await docClient.put({
          TableName: TABLES.AREAS,
          Item: area,
          ConditionExpression: 'attribute_not_exists(id)'
        }).promise();
        console.log(`Inserted area: ${area.name}`);
      } catch (error) {
        if (error.code !== 'ConditionalCheckFailedException') {
          console.error(`Error inserting area ${area.name}:`, error);
        }
      }
    }

    // Insert default users
    const adminPassword = await bcrypt.hash('password', 12);
    const performerPassword = await bcrypt.hash('password', 12);
    const userPassword = await bcrypt.hash('password', 12);

    const defaultUsers = [
      {
        id: 'admin-001',
        name: 'System Admin',
        email: 'admin@eventbooker.com',
        password_hash: adminPassword,
        role: 'admin',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      },
      {
        id: 'performer-001',
        name: 'John Performer',
        email: 'performer@eventbooker.com',
        password_hash: performerPassword,
        role: 'performer',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      },
      {
        id: 'user-001',
        name: 'Jane User',
        email: 'user@eventbooker.com',
        password_hash: userPassword,
        role: 'user',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }
    ];

    for (const user of defaultUsers) {
      try {
        await docClient.put({
          TableName: TABLES.USERS,
          Item: user,
          ConditionExpression: 'attribute_not_exists(id)'
        }).promise();
        console.log(`Inserted user: ${user.email}`);
      } catch (error) {
        if (error.code !== 'ConditionalCheckFailedException') {
          console.error(`Error inserting user ${user.email}:`, error);
        }
      }
    }

    // Insert sample events
    const sampleEvents = [
      {
        id: 'event-001',
        title: 'Rock Concert Night',
        description: 'An electrifying rock concert featuring top bands',
        performer_id: 'performer-001',
        area: 'Mumbai',
        venue: 'Phoenix Mills Arena',
        date: '2025-02-15',
        time: '19:00',
        price: 1500,
        total_tickets: 500,
        available_tickets: 450,
        image_key: 'https://images.pexels.com/photos/1763075/pexels-photo-1763075.jpeg?auto=compress&cs=tinysrgb&w=800',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      },
      {
        id: 'event-002',
        title: 'Classical Music Evening',
        description: 'A mesmerizing evening of classical Indian music',
        performer_id: 'performer-001',
        area: 'Mumbai',
        venue: 'NCPA Auditorium',
        date: '2025-02-20',
        time: '18:30',
        price: 2000,
        total_tickets: 300,
        available_tickets: 280,
        image_key: 'https://images.pexels.com/photos/164743/pexels-photo-164743.jpeg?auto=compress&cs=tinysrgb&w=800',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      },
      {
        id: 'event-003',
        title: 'Comedy Night Special',
        description: 'Stand-up comedy show with renowned comedians',
        performer_id: 'performer-001',
        area: 'Pune',
        venue: 'Hard Rock Cafe',
        date: '2025-02-18',
        time: '20:00',
        price: 800,
        total_tickets: 200,
        available_tickets: 180,
        image_key: 'https://images.pexels.com/photos/713149/pexels-photo-713149.jpeg?auto=compress&cs=tinysrgb&w=800',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      },
      {
        id: 'event-004',
        title: 'Jazz Fusion Night',
        description: 'An evening of smooth jazz and fusion music',
        performer_id: 'performer-001',
        area: 'Delhi',
        venue: 'Blue Frog',
        date: '2025-02-22',
        time: '19:30',
        price: 1200,
        total_tickets: 250,
        available_tickets: 230,
        image_key: 'https://images.pexels.com/photos/164743/pexels-photo-164743.jpeg?auto=compress&cs=tinysrgb&w=800',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      },
      {
        id: 'event-005',
        title: 'Electronic Dance Party',
        description: 'High-energy EDM party with top DJs',
        performer_id: 'performer-001',
        area: 'Bengaluru',
        venue: 'UB City Mall',
        date: '2025-02-25',
        time: '21:00',
        price: 1800,
        total_tickets: 600,
        available_tickets: 550,
        image_key: 'https://images.pexels.com/photos/1763075/pexels-photo-1763075.jpeg?auto=compress&cs=tinysrgb&w=800',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }
    ];

    for (const event of sampleEvents) {
      try {
        await docClient.put({
          TableName: TABLES.EVENTS,
          Item: event,
          ConditionExpression: 'attribute_not_exists(id)'
        }).promise();
        console.log(`Inserted event: ${event.title}`);
      } catch (error) {
        if (error.code !== 'ConditionalCheckFailedException') {
          console.error(`Error inserting event ${event.title}:`, error);
        }
      }
    }

    // Insert sample bookings
    const sampleBookings = [
      {
        id: 'booking-001',
        user_id: 'user-001',
        event_id: 'event-001',
        quantity: 2,
        total_amount: 3000,
        booking_date: new Date().toISOString(),
        status: 'confirmed',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      },
      {
        id: 'booking-002',
        user_id: 'user-001',
        event_id: 'event-002',
        quantity: 1,
        total_amount: 2000,
        booking_date: new Date().toISOString(),
        status: 'confirmed',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }
    ];

    for (const booking of sampleBookings) {
      try {
        await docClient.put({
          TableName: TABLES.BOOKINGS,
          Item: booking,
          ConditionExpression: 'attribute_not_exists(id)'
        }).promise();
        console.log(`Inserted booking: ${booking.id}`);
      } catch (error) {
        if (error.code !== 'ConditionalCheckFailedException') {
          console.error(`Error inserting booking ${booking.id}:`, error);
        }
      }
    }

    console.log('Default data inserted successfully');
  } catch (error) {
    console.error('Error inserting default data:', error);
  }
};

module.exports = {
  dynamodb,
  docClient,
  TABLES,
  initializeTables
};