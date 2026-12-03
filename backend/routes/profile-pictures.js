const multer = require('multer');
const sharp = require('sharp');

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const MAX_INPUT_PIXELS = 20_000_000;
const PROFILE_PICTURE_MIME_TYPE = 'image/webp';
const ALLOWED_INPUT_FORMATS = new Set(['jpeg', 'png', 'webp']);

class InvalidProfilePictureError extends Error {}

const receivePicture = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
    fields: 0,
    parts: 1
  }
}).single('picture');

function handlePictureUpload(req, res, next) {
  receivePicture(req, res, error => {
    if (!error) return next();

    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          message: 'Profile pictures must be 2 MiB or smaller.'
        });
      }
      return res.status(400).json({ message: 'Invalid profile picture upload.' });
    }

    next(error);
  });
}

async function sanitizeProfilePicture(buffer) {
  try {
    const options = {
      animated: true,
      failOn: 'error',
      limitInputPixels: MAX_INPUT_PIXELS,
      sequentialRead: true
    };
    const image = sharp(buffer, options);
    const metadata = await image.metadata();

    if (!ALLOWED_INPUT_FORMATS.has(metadata.format) || (metadata.pages || 1) > 1) {
      throw new InvalidProfilePictureError();
    }

    const sanitized = await image
      .rotate()
      .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85, effort: 4 })
      .toBuffer();

    if (!sanitized.length || sanitized.length > MAX_UPLOAD_BYTES) {
      throw new InvalidProfilePictureError();
    }

    return sanitized;
  } catch (error) {
    if (error instanceof InvalidProfilePictureError) throw error;
    throw new InvalidProfilePictureError('The selected file is not a valid supported image.');
  }
}

function registerProfilePictureRoutes(app, pool, authenticateUser) {
  app.get('/api/profile/me/picture', authenticateUser, async (req, res, next) => {
    try {
      const result = await pool.query(
        'SELECT image_data FROM profile_pictures WHERE user_id = $1',
        [req.user.id]
      );
      if (!result.rowCount) {
        return res.status(404).json({ message: 'Profile picture not found.' });
      }

      res.set({
        'Cache-Control': 'private, no-store',
        'Content-Type': PROFILE_PICTURE_MIME_TYPE,
        'X-Content-Type-Options': 'nosniff'
      });
      res.send(result.rows[0].image_data);
    } catch (error) {
      next(error);
    }
  });

  app.put(
    '/api/profile/me/picture',
    authenticateUser,
    handlePictureUpload,
    async (req, res, next) => {
      if (!req.file) {
        return res.status(400).json({ message: 'Choose a JPEG, PNG, or WebP image.' });
      }

      let sanitized;
      try {
        sanitized = await sanitizeProfilePicture(req.file.buffer);
      } catch {
        return res.status(400).json({
          message: 'The selected file is not a valid, non-animated JPEG, PNG, or WebP image.'
        });
      }

      try {
        await pool.query(
          `INSERT INTO profile_pictures (user_id, image_data, mime_type)
           VALUES ($1, $2, $3)
           ON CONFLICT (user_id) DO UPDATE
           SET image_data = EXCLUDED.image_data,
               mime_type = EXCLUDED.mime_type,
               updated_at = CURRENT_TIMESTAMP`,
          [req.user.id, sanitized, PROFILE_PICTURE_MIME_TYPE]
        );
        res.json({ message: 'Profile picture saved.' });
      } catch (error) {
        next(error);
      }
    }
  );

  app.delete('/api/profile/me/picture', authenticateUser, async (req, res, next) => {
    try {
      await pool.query('DELETE FROM profile_pictures WHERE user_id = $1', [req.user.id]);
      res.json({ message: 'Profile picture removed.' });
    } catch (error) {
      next(error);
    }
  });
}

module.exports = {
  MAX_UPLOAD_BYTES,
  MAX_INPUT_PIXELS,
  sanitizeProfilePicture,
  registerProfilePictureRoutes
};
