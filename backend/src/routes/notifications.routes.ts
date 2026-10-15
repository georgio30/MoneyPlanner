import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { listNotifications, markRead, markAllRead, dismissNotification } from '../controllers/notifications.controller.js';

const router = Router();

router.use(authenticate);
router.get('/', listNotifications);
router.post('/read-all', markAllRead);
router.post('/:id/read', markRead);
router.delete('/:id', dismissNotification);

export default router;
