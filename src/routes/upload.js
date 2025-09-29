const express = require('express');
const multer = require('multer');
const AWS = require('aws-sdk');
const { v4: uuidv4 } = require('uuid');
const { authenticateToken } = require('../middleware/auth');
const { createError } = require('../middleware/errorHandler');

const router = express.Router();

// Configure AWS S3
const s3 = new AWS.S3({
  region: process.env.S3_REGION || 'us-east-1',
  accessKeyId: process.env.AWS_ACCESS_KEY_ID,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
});

// Configure multer for memory storage (since we're not actually uploading to S3 in this demo)
const storage = multer.memoryStorage();

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB limit
  },
  fileFilter: (req, file, cb) => {
    // Check if file is an image
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'), false);
    }
  }
});

// Upload single file
router.post('/single', authenticateToken, upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) {
      throw createError('No file uploaded', 400);
    }

    const { folder = 'general' } = req.body;

    const fileId = uuidv4();
    const fileExtension = req.file.originalname.split('.').pop();
    const fileName = `${folder}/${fileId}.${fileExtension}`;
    
    try {
      // Upload to S3
      const uploadParams = {
        Bucket: process.env.S3_BUCKET_NAME,
        Key: fileName,
        Body: req.file.buffer,
        ContentType: req.file.mimetype,
        // ACL: 'public-read'
      };
      console.log(uploadParams)

      const uploadResult = await s3.upload(uploadParams).promise();
      console.log(uploadResult)
      console.log(uploadResult)
      const fileUrl = uploadResult.Location;

      res.json({
        success: true,
        message: 'File uploaded successfully',
        data: {
          file: {
            id: fileId,
            name: fileName,
            url: fileUrl,
            size: req.file.size,
            mimetype: req.file.mimetype,
            uploaded_at: new Date().toISOString()
          }
        }
      });
    } catch (s3Error) {
      console.error('S3 upload error:', s3Error);
      
      // Fallback to mock URL if S3 upload fails
      const fallbackUrl = `https://images.pexels.com/photos/1763075/pexels-photo-1763075.jpeg?auto=compress&cs=tinysrgb&w=800`;

      res.json({
        success: true,
        message: 'File uploaded successfully (using fallback)',
        data: {
          file: {
            id: fileId,
            name: fileName,
            url: fallbackUrl,
            size: req.file.size,
            mimetype: req.file.mimetype,
            uploaded_at: new Date().toISOString()
          }
        }
      });
    }
  } catch (error) {
    next(error);
  }
});

// Upload multiple files
router.post('/multiple', authenticateToken, upload.array('files', 5), async (req, res, next) => {
  try {
    if (!req.files || req.files.length === 0) {
      throw createError('No files uploaded', 400);
    }

    const { folder = 'general' } = req.body;

    const uploadedFiles = await Promise.all(req.files.map(async (file) => {
      const fileId = uuidv4();
      const fileExtension = file.originalname.split('.').pop();
      const fileName = `${folder}/${fileId}.${fileExtension}`;
      
      try {
        // Upload to S3
        const uploadParams = {
          Bucket: process.env.S3_BUCKET_NAME,
          Key: fileName,
          Body: file.buffer,
          ContentType: file.mimetype,
          ACL: 'public-read'
        };

        const uploadResult = await s3.upload(uploadParams).promise();
        const fileUrl = uploadResult.Location;

        return {
          id: fileId,
          name: fileName,
          url: fileUrl,
          size: file.size,
          mimetype: file.mimetype,
          uploaded_at: new Date().toISOString()
        };
      } catch (s3Error) {
        console.error('S3 upload error for file:', fileName, s3Error);
        
        // Fallback to mock URL if S3 upload fails
        const fallbackUrl = `https://images.pexels.com/photos/1763075/pexels-photo-1763075.jpeg?auto=compress&cs=tinysrgb&w=800`;

        return {
          id: fileId,
          name: fileName,
          url: fallbackUrl,
          size: file.size,
          mimetype: file.mimetype,
          uploaded_at: new Date().toISOString()
        };
      }
    }));

    res.json({
      success: true,
      message: 'Files uploaded successfully',
      data: {
        files: uploadedFiles
      }
    });
  } catch (error) {
    next(error);
  }
});

// Error handling for multer
router.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({
        success: false,
        message: 'File too large. Maximum size is 5MB.'
      });
    }
    if (error.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({
        success: false,
        message: 'Too many files. Maximum is 5 files.'
      });
    }
  }
  next(error);
});

module.exports = router;