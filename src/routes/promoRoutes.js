const express = require('express');
const router = express.Router();

const authController = require('../controllers/authController');
const placeController = require('../controllers/placeController');
const promoController = require('../controllers/promoController');
const favoriteController = require('../controllers/favoriteController');
const analyticsController = require('../controllers/analyticsController');
const regionController = require('../controllers/regionController');
const categoryController = require('../controllers/categoryController');
const adminController = require('../controllers/adminController');

const {
    verifyToken,
    optionalAuth,
    requireAdmin,
    requireMerchant
} = require('../middlewares/authMiddleware');

// АВТОРИЗАЦІЯ
router.post('/auth/register', authController.register);
router.post('/auth/login', authController.login);
router.post('/auth/forgot-password', authController.forgotPassword);
router.post('/auth/reset-password', authController.resetPassword);
router.post('/auth/google', authController.googleAuth);

// КАТЕГОРІЇ ТА МІСТА
router.get('/categories', categoryController.getCategories);
router.post('/categories', verifyToken, requireAdmin, categoryController.createCategory);
router.get('/regions', regionController.getRegions);
router.post('/regions', verifyToken, regionController.createRegion);

// ЗАКЛАДИ (порядок важливий: /places/popular і /places/my — до /places/:id)
router.get('/places/popular', placeController.getPopularPlaces);
router.get('/places/my', verifyToken, requireMerchant, placeController.getMyPlaces);
router.get('/places/:id', optionalAuth, placeController.getPlaceById);
router.delete('/places/:id', verifyToken, requireMerchant, placeController.deletePlace);
router.post('/places', verifyToken, requireMerchant, placeController.createPlace);
router.put('/places/:id', verifyToken, requireMerchant, placeController.updatePlace);

// ВІДГУКИ
router.get('/places/:id/reviews', placeController.getPlaceReviews);
router.post('/places/:id/reviews', verifyToken, placeController.addReview);
router.delete('/reviews/:reviewId', verifyToken, placeController.deleteReview);

// АКЦІЇ
router.get('/promotions', promoController.getPromotions);
router.get('/promotions/my', verifyToken, requireMerchant, promoController.getMyPromotions);
router.get('/promotions/:id', promoController.getPromotionById);
router.post('/promotions', verifyToken, requireMerchant, promoController.createPromotion);
router.put('/promotions/:id', verifyToken, requireMerchant, promoController.updatePromotion);
router.delete('/promotions/:id', verifyToken, requireMerchant, promoController.deletePromotion);

// ОБРАНЕ
// АНАЛІТИКА (вимога 121)
router.post('/events', optionalAuth, analyticsController.trackEvents);
router.get('/merchant/analytics', verifyToken, requireMerchant, analyticsController.getAnalytics);

router.get('/favorites', verifyToken, favoriteController.getMyFavorites);
router.post('/favorites', verifyToken, favoriteController.addFavorite);
router.delete('/favorites/:promotion_id', verifyToken, favoriteController.removeFavorite);

// АДМІН-ПАНЕЛЬ
router.get('/admin/stats', verifyToken, requireAdmin, adminController.getAdminStats);
router.get('/admin/users', verifyToken, requireAdmin, adminController.getAllUsers);
router.put('/admin/users/:id/role', verifyToken, requireAdmin, adminController.updateUserRole);
router.get('/admin/places', verifyToken, requireAdmin, adminController.getAllPlaces);
router.get('/admin/places/pending', verifyToken, requireAdmin, adminController.getPendingPlaces);
router.put('/admin/places/:id/approve', verifyToken, requireAdmin, adminController.approvePlace);
router.get('/admin/places/rejected', verifyToken, requireAdmin, adminController.getRejectedPlaces);
router.put('/admin/places/:id/reject', verifyToken, requireAdmin, adminController.rejectPlace);
router.put('/admin/promotions/:id/visibility', verifyToken, requireAdmin, adminController.setPromotionVisibility);
router.get('/admin/promotions', verifyToken, requireAdmin, adminController.getAllPromotions);

module.exports = router;