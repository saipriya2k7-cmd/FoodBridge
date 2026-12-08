import React, { useRef, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Camera, CheckCircle2, ImagePlus, Link2, ShieldCheck, Trash2 } from 'lucide-react';
import {
  FOOD_CATEGORIES,
  FoodCategory,
  QUANTITY_UNITS,
  QuantityUnit,
  STORAGE_CONDITIONS,
  StorageCondition,
  UserPrivateContact,
  UserProfile,
} from '../types';
import { createSafeId, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  buildIsoLikeFrom12h,
  formatDateTime12h,
  formatSingle12hValue,
  Meridiem,
  parseDateTimeParts12h,
} from '../utils/timeFormat';
import { FoodCategoryVisual } from './BowlIllustration';

interface DonateFoodViewProps {
  profile: UserProfile;
  privateContact: UserPrivateContact | null;
  onDonationCreated: () => Promise<void>;
}

const HOURS_12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const MINUTES_STEP = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

function roundMinute5(min: number): number {
  return (Math.round(min / 5) * 5) % 60;
}

export function DonateFoodView({
  profile,
  privateContact,
  onDonationCreated,
}: DonateFoodViewProps) {
  const defaultPrepParts = parseDateTimeParts12h(
    new Date(Date.now() - 3600 * 1000).toISOString().slice(0, 16)
  );
  const defaultExpParts = parseDateTimeParts12h(
    new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 16)
  );
  const todayDate = new Date().toISOString().slice(0, 10);

  const [foodName, setFoodName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<FoodCategory>('Cooked Meals');
  const [quantity, setQuantity] = useState<number>(20);
  const [quantityUnit, setQuantityUnit] = useState<QuantityUnit>('meals');
  const [estimatedKg, setEstimatedKg] = useState<number>(10);
  const [imageUrl, setImageUrl] = useState('');
  const [locationArea, setLocationArea] = useState(privateContact?.fullAddress || '');
  const [city, setCity] = useState(profile.city || '');

  // 12-Hour Preparation Time State
  const [prepDate, setPrepDate] = useState(defaultPrepParts.date);
  const [prepHour, setPrepHour] = useState(defaultPrepParts.hour12);
  const [prepMinute, setPrepMinute] = useState(roundMinute5(defaultPrepParts.minute));
  const [prepMeridiem, setPrepMeridiem] = useState<Meridiem>(defaultPrepParts.meridiem);

  // 12-Hour Expiry Time State
  const [expDate, setExpDate] = useState(defaultExpParts.date);
  const [expHour, setExpHour] = useState(defaultExpParts.hour12);
  const [expMinute, setExpMinute] = useState(roundMinute5(defaultExpParts.minute));
  const [expMeridiem, setExpMeridiem] = useState<Meridiem>(defaultExpParts.meridiem);

  const [storageCondition, setStorageCondition] =
    useState<StorageCondition>('Keep Hot (>60°C)');
  const [allergens, setAllergens] = useState('None');
  const [pickupDate, setPickupDate] = useState(todayDate);

  // 12-Hour Pickup Window State
  const [winStartHour, setWinStartHour] = useState(3);
  const [winStartMin, setWinStartMin] = useState(0);
  const [winStartMeridiem, setWinStartMeridiem] = useState<Meridiem>('PM');
  const [winEndHour, setWinEndHour] = useState(6);
  const [winEndMin, setWinEndMin] = useState(0);
  const [winEndMeridiem, setWinEndMeridiem] = useState<Meridiem>('PM');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const preparedAt = buildIsoLikeFrom12h(prepDate, prepHour, prepMinute, prepMeridiem);
  const expiresAt = buildIsoLikeFrom12h(expDate, expHour, expMinute, expMeridiem);
  const pickupTimeWindow = `${formatSingle12hValue(winStartHour, winStartMin, winStartMeridiem)} - ${formatSingle12hValue(winEndHour, winEndMin, winEndMeridiem)}`;

  function handleFoodPhotoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Please select a valid image file (JPG, PNG, or WebP).');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 360;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setErrorMsg('Unable to process image in this browser.');
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);

        let dataUrl = canvas.toDataURL('image/jpeg', 0.68);
        if (dataUrl.length > 34000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.5);
        }
        if (dataUrl.length > 34000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.36);
        }
        if (dataUrl.length > 35000) {
          setErrorMsg('Selected image is too large. Please try a smaller photo or paste an image URL.');
          return;
        }
        setImageUrl(dataUrl);
      };
      img.onerror = () => setErrorMsg('Could not read the selected image.');
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (foodName.trim().length < 2) {
      setErrorMsg('Please enter a descriptive food name.');
      return;
    }
    if (locationArea.trim().length < 2 || city.trim().length < 2) {
      setErrorMsg('Please enter a valid pickup area and city (at least 2 characters each).');
      return;
    }
    if (quantity <= 0 || estimatedKg <= 0) {
      setErrorMsg('Quantity and estimated weight must be greater than zero.');
      return;
    }
    const trimmedImg = imageUrl.trim();
    if (
      trimmedImg &&
      !trimmedImg.startsWith('https://') &&
      !trimmedImg.startsWith('http://') &&
      !trimmedImg.startsWith('data:image/') &&
      !trimmedImg.startsWith('/src/assets/images/')
    ) {
      setErrorMsg('Photo must be captured/uploaded or use a valid https:// image URL.');
      return;
    }

    setSubmitting(true);
    const id = createSafeId('don');
    try {
      await setDoc(doc(db, 'donations', id), {
        id,
        donorId: profile.uid,
        donorName: profile.displayName,
        donorOrg: profile.organizationName,
        foodName: foodName.trim().slice(0, 120),
        description: description.trim().slice(0, 600),
        category,
        quantity: Number(quantity),
        quantityUnit,
        estimatedKg: Number(estimatedKg),
        imageUrl: trimmedImg.slice(0, 35000),
        locationArea: locationArea.trim().slice(0, 160),
        city: city.trim().slice(0, 80),
        preparedAt: preparedAt.trim().slice(0, 64),
        expiresAt: expiresAt.trim().slice(0, 64),
        storageCondition,
        allergens: (allergens.trim() || 'None').slice(0, 200),
        pickupDate: pickupDate.trim().slice(0, 40),
        pickupTimeWindow: pickupTimeWindow.trim().slice(0, 80),
        status: 'available',
        acceptedRequestId: '',
        acceptedNgoId: '',
        reportCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setFoodName('');
      setDescription('');
      setImageUrl('');
      setSuccessMsg('Food donation published! Nearby NGOs can now view and request it.');
      await onDonationCreated();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `donations/${id}`);
    } finally {
      setSubmitting(false);
    }
  }

  const inputCls =
    'w-full px-3.5 py-2.5 glass-input rounded-xl text-sm text-[#1F1D1A] placeholder:text-[#6E6659]/70 focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40';
  const selectMiniCls =
    'px-2.5 py-2 glass-input rounded-xl text-xs font-semibold text-[#1F1D1A] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      {/* Main Form */}
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-2 glass-card rounded-3xl p-6 sm:p-8 space-y-6"
      >
        <div className="border-b border-white/70 pb-4">
          <div className="h-1 w-10 rounded-full bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] mb-3" />
          <h1 className="font-display text-2xl font-extrabold text-[#1F1D1A]">
            Donate Surplus Food
          </h1>
          <p className="text-sm text-[#5D554A] mt-1">
            Share fresh surplus meals or groceries. Your phone number and exact address remain private until you approve an NGO pickup request.
          </p>
        </div>

        {errorMsg && (
          <div className="bg-red-50/90 border border-red-200 text-red-900 rounded-xl px-4 py-3 text-sm">
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="bg-emerald-50/90 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-3 text-sm flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Section 1: Food Details */}
        <div className="space-y-4">
          <h2 className="font-display text-base font-bold text-[#1F1D1A]">
            01. Food Details
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                Food Name *
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={foodName}
                onChange={(e) => setFoodName(e.target.value)}
                placeholder="e.g. Staple Meal Boxes (Rice, Dal, Roti & Sabzi)"
                className={inputCls}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                Category *
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as FoodCategory)}
                className={inputCls}
              >
                {FOOD_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
              Description &amp; Packaging
            </label>
            <textarea
              rows={2}
              maxLength={600}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Sealed containers of rice, yellow dal, 4 chapatis each, and veg sabzi prepared today..."
              className={inputCls}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                Quantity *
              </label>
              <input
                type="number"
                required
                min={1}
                max={100000}
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className={`${inputCls} tabular-nums`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                Unit *
              </label>
              <select
                value={quantityUnit}
                onChange={(e) => setQuantityUnit(e.target.value as QuantityUnit)}
                className={inputCls}
              >
                {QUANTITY_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                Estimated Weight (kg) *
              </label>
              <input
                type="number"
                required
                min={0.5}
                step={0.5}
                max={100000}
                value={estimatedKg}
                onChange={(e) => setEstimatedKg(Number(e.target.value))}
                className={`${inputCls} tabular-nums`}
              />
            </div>
          </div>

          <div className="space-y-3">
            <label className="block text-xs font-semibold text-[#1F1D1A]">
              Food Photo (Click Photo, Upload Image, or Paste URL)
            </label>

            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFoodPhotoFile}
              className="hidden"
            />
            <input
              ref={uploadInputRef}
              type="file"
              accept="image/*"
              onChange={handleFoodPhotoFile}
              className="hidden"
            />

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="px-4 py-2.5 bg-white/80 hover:bg-white border border-white/90 rounded-xl text-xs font-semibold text-[#1F1D1A] shadow-xs inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <Camera className="w-4 h-4 text-[#EB8B3E]" />
                Click Photo
              </button>
              <button
                type="button"
                onClick={() => uploadInputRef.current?.click()}
                className="px-4 py-2.5 bg-white/80 hover:bg-white border border-white/90 rounded-xl text-xs font-semibold text-[#1F1D1A] shadow-xs inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <ImagePlus className="w-4 h-4 text-[#EB8B3E]" />
                Add Image
              </button>
              {imageUrl && (
                <button
                  type="button"
                  onClick={() => setImageUrl('')}
                  className="px-3.5 py-2.5 bg-white/75 hover:bg-red-50 border border-white/90 rounded-xl text-xs font-semibold text-red-700 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove Photo
                </button>
              )}
            </div>

            <div className="relative">
              <Link2 className="w-4 h-4 text-[#6E6659] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                maxLength={35000}
                value={imageUrl.startsWith('data:image/') ? '' : imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder={
                  imageUrl.startsWith('data:image/')
                    ? 'Photo added from device (see Live Preview)'
                    : 'Or paste an https:// image URL'
                }
                className={`${inputCls} pl-10`}
              />
            </div>

            {imageUrl && (
              <div className="flex items-center gap-3 p-2.5 bg-white/55 border border-white/85 rounded-2xl">
                <img
                  src={imageUrl}
                  alt={foodName || 'Food preview'}
                  className="w-16 h-12 rounded-xl object-cover border border-white/90 shrink-0"
                />
                <span className="text-xs font-medium text-[#3D372F]">
                  {imageUrl.startsWith('data:image/')
                    ? 'Photo ready from your camera / gallery'
                    : 'Image linked via URL'}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Section 2: Food Safety Information (12-Hour Time) */}
        <div className="space-y-4 pt-4 border-t border-white/70">
          <h2 className="font-display text-base font-bold text-[#1F1D1A]">
            02. Food Safety Information (12-Hour Format)
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-white/45 border border-white/80 rounded-2xl p-3.5 space-y-2">
              <label className="block text-xs font-semibold text-[#1F1D1A]">
                Preparation / Packing Time *
              </label>
              <input
                type="date"
                required
                value={prepDate}
                onChange={(e) => setPrepDate(e.target.value)}
                className={`${inputCls} tabular-nums`}
              />
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Preparation hour"
                  value={prepHour}
                  onChange={(e) => setPrepHour(Number(e.target.value))}
                  className={selectMiniCls}
                >
                  {HOURS_12.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
                <span className="font-bold text-xs text-[#5D554A]">:</span>
                <select
                  aria-label="Preparation minute"
                  value={prepMinute}
                  onChange={(e) => setPrepMinute(Number(e.target.value))}
                  className={selectMiniCls}
                >
                  {MINUTES_STEP.map((m) => (
                    <option key={m} value={m}>
                      {String(m).padStart(2, '0')}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Preparation AM or PM"
                  value={prepMeridiem}
                  onChange={(e) => setPrepMeridiem(e.target.value as Meridiem)}
                  className={selectMiniCls}
                >
                  <option value="AM">AM</option>
                  <option value="PM">PM</option>
                </select>
              </div>
            </div>

            <div className="bg-white/45 border border-white/80 rounded-2xl p-3.5 space-y-2">
              <label className="block text-xs font-semibold text-[#1F1D1A]">
                Safe Consumption / Expiry Time *
              </label>
              <input
                type="date"
                required
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className={`${inputCls} tabular-nums`}
              />
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Expiry hour"
                  value={expHour}
                  onChange={(e) => setExpHour(Number(e.target.value))}
                  className={selectMiniCls}
                >
                  {HOURS_12.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
                <span className="font-bold text-xs text-[#5D554A]">:</span>
                <select
                  aria-label="Expiry minute"
                  value={expMinute}
                  onChange={(e) => setExpMinute(Number(e.target.value))}
                  className={selectMiniCls}
                >
                  {MINUTES_STEP.map((m) => (
                    <option key={m} value={m}>
                      {String(m).padStart(2, '0')}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Expiry AM or PM"
                  value={expMeridiem}
                  onChange={(e) => setExpMeridiem(e.target.value as Meridiem)}
                  className={selectMiniCls}
                >
                  <option value="AM">AM</option>
                  <option value="PM">PM</option>
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                Storage Condition *
              </label>
              <select
                value={storageCondition}
                onChange={(e) => setStorageCondition(e.target.value as StorageCondition)}
                className={inputCls}
              >
                {STORAGE_CONDITIONS.map((sc) => (
                  <option key={sc} value={sc}>
                    {sc}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                Allergens / Handling Notes
              </label>
              <input
                type="text"
                maxLength={200}
                value={allergens}
                onChange={(e) => setAllergens(e.target.value)}
                placeholder="e.g. Dairy, Nuts, Gluten, or None"
                className={inputCls}
              />
            </div>
          </div>
        </div>

        {/* Section 3: Pickup Coordination */}
        <div className="space-y-4 pt-4 border-t border-white/70">
          <h2 className="font-display text-base font-bold text-[#1F1D1A]">
            03. Pickup Location &amp; Window
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                Neighborhood / Pickup Area *
              </label>
              <input
                type="text"
                required
                maxLength={160}
                value={locationArea}
                onChange={(e) => setLocationArea(e.target.value)}
                placeholder="e.g. Indiranagar 100ft Road"
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                City *
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Bengaluru"
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                Pickup Date *
              </label>
              <input
                type="date"
                required
                value={pickupDate}
                onChange={(e) => setPickupDate(e.target.value)}
                className={`${inputCls} tabular-nums`}
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#1F1D1A]">
                Pickup Time Window (12-Hour) *
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label="Pickup start hour"
                  value={winStartHour}
                  onChange={(e) => setWinStartHour(Number(e.target.value))}
                  className={selectMiniCls}
                >
                  {HOURS_12.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Pickup start minute"
                  value={winStartMin}
                  onChange={(e) => setWinStartMin(Number(e.target.value))}
                  className={selectMiniCls}
                >
                  {MINUTES_STEP.map((m) => (
                    <option key={m} value={m}>
                      {String(m).padStart(2, '0')}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Pickup start AM or PM"
                  value={winStartMeridiem}
                  onChange={(e) => setWinStartMeridiem(e.target.value as Meridiem)}
                  className={selectMiniCls}
                >
                  <option value="AM">AM</option>
                  <option value="PM">PM</option>
                </select>
                <span className="text-xs font-bold text-[#5D554A] px-0.5">to</span>
                <select
                  aria-label="Pickup end hour"
                  value={winEndHour}
                  onChange={(e) => setWinEndHour(Number(e.target.value))}
                  className={selectMiniCls}
                >
                  {HOURS_12.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Pickup end minute"
                  value={winEndMin}
                  onChange={(e) => setWinEndMin(Number(e.target.value))}
                  className={selectMiniCls}
                >
                  {MINUTES_STEP.map((m) => (
                    <option key={m} value={m}>
                      {String(m).padStart(2, '0')}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Pickup end AM or PM"
                  value={winEndMeridiem}
                  onChange={(e) => setWinEndMeridiem(e.target.value as Meridiem)}
                  className={selectMiniCls}
                >
                  <option value="AM">AM</option>
                  <option value="PM">PM</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="px-6 py-3 bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] disabled:opacity-60 text-white font-semibold text-sm rounded-xl shadow-md hover:opacity-95 transition-opacity cursor-pointer"
          >
            {submitting ? 'Publishing Donation...' : 'Publish Food Donation'}
          </button>
        </div>
      </form>

      {/* Glass Live Preview Card */}
      <aside className="glass-card rounded-3xl overflow-hidden sticky top-24">
        <div className="px-5 py-3.5 bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white">
          <h3 className="font-display text-sm font-bold">
            Live Listing Preview
          </h3>
        </div>
        <FoodCategoryVisual
          category={category}
          imageUrl={imageUrl}
          foodName={foodName || category}
          className="w-full h-40 border-b border-white/70"
        />
        <div className="p-5 space-y-3">
          <div className="text-xs text-[#5D554A]">
            {category} · <strong className="text-[#1F1D1A] tabular-nums">{quantity} {quantityUnit}</strong> ({estimatedKg} kg)
          </div>
          <div>
            <h4 className="font-display text-lg font-bold text-[#1F1D1A]">
              {foodName || 'Your Food Listing Title'}
            </h4>
            <p className="text-xs text-[#5D554A] mt-0.5">
              Donated by {profile.organizationName}
            </p>
          </div>
          <div className="pt-3 border-t border-white/70 text-xs space-y-1 text-[#3D372F]">
            <div>Storage: <strong className="text-[#1F1D1A]">{storageCondition}</strong></div>
            <div>Safe until: <strong className="font-mono text-[#1F1D1A]">{formatDateTime12h(expiresAt)}</strong></div>
            <div>Pickup: {pickupDate} · {pickupTimeWindow}</div>
            <div>Area: {locationArea || 'Neighborhood'}, {city || 'City'}</div>
          </div>
          <div className="pt-3 border-t border-white/70 flex items-start gap-2 text-xs text-[#5D554A]">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <span>
              Your contact phone and exact pickup address are only revealed to the approved NGO after you accept their request.
            </span>
          </div>
        </div>
      </aside>
    </div>
  );
}
