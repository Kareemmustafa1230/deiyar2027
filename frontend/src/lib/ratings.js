const GUEST_FAVORITE_MIN_RATING = 9
// Like Airbnb, one glowing review isn't enough: the badge needs a few stays behind it.
const GUEST_FAVORITE_MIN_REVIEWS = 3

/** Places rated 9 or higher out of 10 across at least 3 reviews earn the "guest favorite" highlight. */
export const isGuestFavorite = (rating, reviewsCount) => rating >= GUEST_FAVORITE_MIN_RATING && reviewsCount >= GUEST_FAVORITE_MIN_REVIEWS
