const GUEST_FAVORITE_MIN_RATING = 9

/** Places rated 9 or higher out of 10 by at least one guest earn the "guest favorite" highlight. */
export const isGuestFavorite = (rating, reviewsCount) => rating >= GUEST_FAVORITE_MIN_RATING && reviewsCount > 0
