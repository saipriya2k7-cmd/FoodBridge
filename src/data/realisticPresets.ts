import { FoodCategory, FoodDonation, QuantityUnit, StorageCondition } from '../types';

export interface RealisticFoodPreset {
  id: string;
  label: string;
  foodName: string;
  description: string;
  category: FoodCategory;
  quantity: number;
  quantityUnit: QuantityUnit;
  estimatedKg: number;
  imageUrl: string;
  locationArea: string;
  storageCondition: StorageCondition;
  allergens: string;
  pickupTimeWindow: string;
}

export const REALISTIC_FOOD_IMAGES = {
  stapleMealBoxes: '/src/assets/images/staple_meal_boxes_1796656986289.jpg',
  eventBiryaniTrays: '/src/assets/images/event_biryani_trays_1796656986682.jpg',
  homeCookedMeals: '/src/assets/images/home_cooked_meals_1796656987302.jpg',
  restaurantCurryPacks: '/src/assets/images/restaurant_curry_packs_1796656987361.jpg',
} as const;

export const REALISTIC_FOOD_PRESETS: RealisticFoodPreset[] = [
  {
    id: 'staple-boxes',
    label: 'Staple Meal Boxes',
    foodName: 'Staple Meal Boxes (Rice, Dal, Roti & Sabzi)',
    description:
      'Steamed rice, yellow dal tadka, soft chapatis, and mixed vegetable sabzi packed in clean sealed containers.',
    category: 'Cooked Meals',
    quantity: 40,
    quantityUnit: 'meals',
    estimatedKg: 16,
    imageUrl: REALISTIC_FOOD_IMAGES.stapleMealBoxes,
    locationArea: 'Indiranagar 12th Main',
    storageCondition: 'Keep Hot (>60°C)',
    allergens: 'Wheat (Gluten), Ghee (Dairy)',
    pickupTimeWindow: '2:00 PM - 5:00 PM',
  },
  {
    id: 'event-surplus',
    label: 'Event & Catering Surplus',
    foodName: 'Event Surplus: Vegetable Biryani, Pulao & Sambar Trays',
    description:
      'Extra untouched catering trays of vegetable biryani, jeera pulao, and hot sambar from a daytime event.',
    category: 'Cooked Meals',
    quantity: 60,
    quantityUnit: 'meals',
    estimatedKg: 24,
    imageUrl: REALISTIC_FOOD_IMAGES.eventBiryaniTrays,
    locationArea: 'Koramangala 4th Block Hall',
    storageCondition: 'Keep Hot (>60°C)',
    allergens: 'Cashews, Dairy',
    pickupTimeWindow: '4:00 PM - 7:30 PM',
  },
  {
    id: 'home-cooked',
    label: 'Home-Cooked Excess',
    foodName: 'Home-Cooked Excess: Dal, Sabzi, Rice & Chapati',
    description:
      'Freshly cooked extra portions prepared at home today, safely packed in clean airtight containers.',
    category: 'Cooked Meals',
    quantity: 12,
    quantityUnit: 'meals',
    estimatedKg: 5,
    imageUrl: REALISTIC_FOOD_IMAGES.homeCookedMeals,
    locationArea: 'Jayanagar 3rd Block',
    storageCondition: 'Room Temperature',
    allergens: 'Wheat (Gluten)',
    pickupTimeWindow: '6:00 PM - 8:30 PM',
  },
  {
    id: 'restaurant-surplus',
    label: 'Restaurant Surplus Packs',
    foodName: 'Restaurant Surplus: Paneer Curry, Mix Veg, Dal & Rotis',
    description:
      'Sealed surplus takeaway containers from evening restaurant service, labeled and ready for pickup.',
    category: 'Cooked Meals',
    quantity: 35,
    quantityUnit: 'meals',
    estimatedKg: 14,
    imageUrl: REALISTIC_FOOD_IMAGES.restaurantCurryPacks,
    locationArea: 'HSR Layout Sector 2',
    storageCondition: 'Refrigerated (2-4°C)',
    allergens: 'Dairy (Paneer), Wheat',
    pickupTimeWindow: '9:00 PM - 11:00 PM',
  },
];

export const LEGACY_SAMPLE_PRESET_MAP: Record<string, RealisticFoodPreset> = {
  'Artisan Sourdough & Whole Wheat Loaves': REALISTIC_FOOD_PRESETS[0],
  'Fresh Vegetable Pulao & Dal Trays': REALISTIC_FOOD_PRESETS[1],
  'Farm-Fresh Tomatoes, Carrots & Greens': REALISTIC_FOOD_PRESETS[2],
  'Packaged Lentils, Rice & Dry Rations': REALISTIC_FOOD_PRESETS[3],
};

export function upgradeLegacyDonationForDisplay(donation: FoodDonation): FoodDonation {
  const preset = LEGACY_SAMPLE_PRESET_MAP[donation.foodName];
  if (!preset || donation.imageUrl) {
    return donation;
  }
  return {
    ...donation,
    foodName: preset.foodName,
    description: preset.description,
    category: preset.category,
    quantity: preset.quantity,
    quantityUnit: preset.quantityUnit,
    estimatedKg: preset.estimatedKg,
    imageUrl: preset.imageUrl,
    storageCondition: preset.storageCondition,
    allergens: preset.allergens,
  };
}

export function resolveFallbackFoodImage(foodName: string, category: FoodCategory): string {
  const lower = foodName.toLowerCase();
  if (lower.includes('biryani') || lower.includes('pulao') || lower.includes('sambar') || lower.includes('event')) {
    return REALISTIC_FOOD_IMAGES.eventBiryaniTrays;
  }
  if (lower.includes('home') || lower.includes('tiffin')) {
    return REALISTIC_FOOD_IMAGES.homeCookedMeals;
  }
  if (lower.includes('paneer') || lower.includes('restaurant') || lower.includes('curry')) {
    return REALISTIC_FOOD_IMAGES.restaurantCurryPacks;
  }
  if (category === 'Cooked Meals') {
    return REALISTIC_FOOD_IMAGES.stapleMealBoxes;
  }
  return '';
}
