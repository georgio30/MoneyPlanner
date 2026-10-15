import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { listCategories, createCategory, updateCategory, deleteCategory } from '../controllers/categories.controller.js';

const router = Router();

router.use(authenticate);
router.get('/', listCategories);
router.post('/', createCategory);
router.put('/:id', updateCategory);
router.delete('/:id', deleteCategory);

export default router;
