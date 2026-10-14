import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { listCategories, createCategory } from '../controllers/categories.controller.js';

const router = Router();

router.use(authenticate);
router.get('/', listCategories);
router.post('/', createCategory);

export default router;
