import React, { useRef, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Camera, Clock, ImagePlus, Link2, Trash2, X } from 'lucide-react';
import {
  FOOD_CATEGORIES,
  FoodCategory,
  FoodDonation,
  QUANTITY_UNITS,
  QuantityUnit,
  STORAGE_CONDITIONS,
  StorageCondition,
} from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  buildIsoLikeFrom12h,
  formatSingle12hValue,
  Meridiem,
  parseDateTimeParts12h,
  parseTimeWindow12h,
} from '../utils/timeFormat';

interface EditDonationModalProps {
  donation: FoodDonation;
  remainingSeconds: number;
  onClose: () => void;
  onSaved: (foodName: string) => void;
}

const HOURS_12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const MINUTES_STEP = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

function roundMinute5(min: number): number {
  return (Math.round(min / 5) * 5) % 60;
}

export function EditDonationModal({
  donation,
  remainingSeconds,
  onClose,
  onSaved,
}: EditDonationModalProps) {
  const prepInit = parseDateTimeParts12h(donation.preparedAt);
  const expInit = parseDateTimeParts12h(donation.expiresAt);
  const winInit = parseTimeWindow12h(donation.pickupTimeWindow);

  const [foodName, setFoodName] = useState(donation.foodName);
  const [description, setDescription] = useState(donation.description);
  const [category, setCategory] = useState<FoodCategory>(donation.category);
  const [quantity, setQuantity] = useState<number>(donation.quantity);
  const [quantityUnit, setQuantityUnit] = useState<QuantityUnit>(donation.quantityUnit);
  const [estimatedKg, setEstimatedKg] = useState<number>(donation.estimatedKg);
  const [imageUrl, setImageUrl] = useState(donation.imageUrl || '');
  const [locationArea, setLocationArea] = useState(donation.locationArea);
  const [city, setCity] = useState(donation.city);
  const [storageCondition, setStorageCondition] = useState<StorageCondition>(
    donation.storageCondition
  );
  const [allergens, setAllergens] = useState(donation.allergens || 'None');
  const [pickupDate, setPickupDate] = useState(donation.pickupDate);

  const [prepDate, setPrepDate] = useState(prepInit.date);
  const [prepHour, setPrepHour] = useState(prepInit.hour12);
  const [prepMinute, setPrepMinute] = useState(roundMinute5(prepInit.minute));
  const [prepMeridiem, setPrepMeridiem] = useState<Meridiem>(prepInit.meridiem);

  const [expDate, setExpDate] = useState(expInit.date);
  const [expHour, setExpHour] = useState(expInit.hour12);
  const [expMinute, setExpMinute] = useState(roundMinute5(expInit.minute));
  const [expMeridiem, setExpMeridiem] = useState<Meridiem>(expInit.meridiem);

  const [winStartHour, setWinStartHour] = useState(winInit.startHour);
  const [winStartMin, setWinStartMin] = useState(roundMinute5(winInit.startMinute));
  const [winStartMeridiem, setWinStartMeridiem] = useState<Meridiem>(winInit.startMeridiem);
  const [winEndHour, setWinEndHour] = useState(winInit.endHour);
  const [winEndMin, setWinEndMin] = useState(roundMinute5(winInit.endMinute));
  const [winEndMeridiem, setWinEndMeridiem] = useState<Meridiem>(winInit.endMeridiem);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const remMins = Math.floor(Math.max(0, remainingSeconds) / 60);
  const remSecs = Math.max(0, remainingSeconds) % 60;
  const expired = remainingSeconds <= 0;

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
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);

        let dataUrl = canvas.toDataURL('image/jpeg', 0.68);
        if (dataUrl.length > 34000) dataUrl = canvas.toDataURL('image/jpeg', 0.5);
        if (dataUrl.length > 34000) dataUrl = canvas.toDataURL('image/jpeg', 0.36);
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

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    const createdMs = donation.createdAt?.toMillis?.();
    const isWindowElapsed =
      expired || (typeof createdMs === 'number' && Date.now() - createdMs >= 15 * 60 * 1000);
    if (isWindowElapsed) {
      setErrorMsg('The 15-minute edit window for this posting has ended.');
      return;
    }
    if (foodName.trim().length < 2) {
      setErrorMsg('Please enter a descriptive food name.');
      return;
    }
    if (locationArea.trim().length < 2 || city.trim().length < 2) {
      setErrorMsg('Please enter a valid pickup area and city.');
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

    const preparedAt = buildIsoLikeFrom12h(prepDate, prepHour, prepMinute, prepMeridiem);
    const expiresAt = buildIsoLikeFrom12h(expDate, expHour, expMinute, expMeridiem);
    const pickupTimeWindow = `${formatSingle12hValue(winStartHour, winStartMin, winStartMeridiem)} - ${formatSingle12hValue(winEndHour, winEndMin, winEndMeridiem)}`;

    setSaving(true);
    try {
      await updateDoc(doc(db, 'donations', donation.id), {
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
        updatedAt: serverTimestamp(),
      });
      onSaved(foodName.trim());
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `donations/${donation.id}`);
    } finally {
      setSaving(false);
    }
  }

  const inputCls =
    'w-full px-3.5 py-2 glass-input rounded-xl text-sm text-[#1F1D1A] focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40';
  const selectMiniCls =
    'px-2 py-1.5 glass-input rounded-xl text-xs font-semibold text-[#1F1D1A] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40';

  return (
    <div className="fixed inset-0 z-50 bg-[#1F1D1A]/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="glass-card-strong rounded-3xl max-w-2xl w-full p-6 my-8 space-y-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 border-b border-white/70 pb-3">
          <div>
            <h3 className="font-display text-xl font-bold text-[#1F1D1A]">
              Edit Food Donation
            </h3>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#B85B14] mt-0.5 tabular-nums">
              <Clock className="w-3.5 h-3.5" />
              {expired ? (
                <span className="text-red-700">15-minute edit window expired</span>
              ) : (
                <span>
                  {remMins}m {String(remSecs).padStart(2, '0')}s remaining in 15-min edit window
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit modal"
            className="p-1.5 rounded-xl text-[#5D554A] hover:bg-white/70 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMsg && (
          <div className="bg-red-50/90 border border-red-200 text-red-900 rounded-xl px-4 py-2.5 text-xs font-medium">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
              className={inputCls}
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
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
                Weight (kg) *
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

          {/* Photo Update */}
          <div className="space-y-2 bg-white/45 border border-white/80 rounded-2xl p-3">
            <label className="block text-xs font-semibold text-[#1F1D1A]">
              Food Photo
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
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="px-3 py-1.5 bg-white/85 hover:bg-white border border-white rounded-xl text-xs font-semibold text-[#1F1D1A] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-[#EB8B3E]" />
                Click Photo
              </button>
              <button
                type="button"
                onClick={() => uploadInputRef.current?.click()}
                className="px-3 py-1.5 bg-white/85 hover:bg-white border border-white rounded-xl text-xs font-semibold text-[#1F1D1A] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ImagePlus className="w-3.5 h-3.5 text-[#EB8B3E]" />
                Add Image
              </button>
              {imageUrl && (
                <button
                  type="button"
                  onClick={() => setImageUrl('')}
                  className="px-3 py-1.5 bg-white/80 hover:bg-red-50 border border-white rounded-xl text-xs font-semibold text-red-700 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove
                </button>
              )}
            </div>
            <div className="relative">
              <Link2 className="w-4 h-4 text-[#6E6659] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                maxLength={35000}
                value={imageUrl.startsWith('data:image/') ? '' : imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder={
                  imageUrl.startsWith('data:image/')
                    ? 'Photo updated from device'
                    : 'Or paste an https:// image URL'
                }
                className={`${inputCls} pl-9`}
              />
            </div>
          </div>

          {/* 12h Prep & Expiry */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-white/45 border border-white/80 rounded-2xl p-3 space-y-2">
              <label className="block text-xs font-semibold text-[#1F1D1A]">
                Preparation Time (12-Hour) *
              </label>
              <input
                type="date"
                required
                value={prepDate}
                onChange={(e) => setPrepDate(e.target.value)}
                className={`${inputCls} tabular-nums`}
              />
              <div className="flex items-center gap-1">
                <select
                  value={prepHour}
                  onChange={(e) => setPrepHour(Number(e.target.value))}
                  className={selectMiniCls}
                >
                  {HOURS_12.map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </select>
                <span className="text-xs font-bold">:</span>
                <select
                  value={prepMinute}
                  onChange={(e) => setPrepMinute(Number(e.target.value))}
                  className={selectMiniCls}
                >
                  {MINUTES_STEP.map((m) => (
                    <option key={m} value={m}>{String(m).padStart(2, '0')}</option>
                  ))}
                </select>
                <select
                  value={prepMeridiem}
                  onChange={(e) => setPrepMeridiem(e.target.value as Meridiem)}
                  className={selectMiniCls}
                >
                  <option value="AM">AM</option>
                  <option value="PM">PM</option>
                </select>
              </div>
            </div>

            <div className="bg-white/45 border border-white/80 rounded-2xl p-3 space-y-2">
              <label className="block text-xs font-semibold text-[#1F1D1A]">
                Safe Until / Expiry (12-Hour) *
              </label>
              <input
                type="date"
                required
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className={`${inputCls} tabular-nums`}
              />
              <div className="flex items-center gap-1">
                <select
                  value={expHour}
                  onChange={(e) => setExpHour(Number(e.target.value))}
                  className={selectMiniCls}
                >
                  {HOURS_12.map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </select>
                <span className="text-xs font-bold">:</span>
                <select
                  value={expMinute}
                  onChange={(e) => setExpMinute(Number(e.target.value))}
                  className={selectMiniCls}
                >
                  {MINUTES_STEP.map((m) => (
                    <option key={m} value={m}>{String(m).padStart(2, '0')}</option>
                  ))}
                </select>
                <select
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                  <option key={sc} value={sc}>{sc}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                Allergens / Notes
              </label>
              <input
                type="text"
                maxLength={200}
                value={allergens}
                onChange={(e) => setAllergens(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                Pickup Area *
              </label>
              <input
                type="text"
                required
                maxLength={160}
                value={locationArea}
                onChange={(e) => setLocationArea(e.target.value)}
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
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
            <div>
              <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                Pickup Window (12-Hour) *
              </label>
              <div className="flex flex-wrap items-center gap-1">
                <select
                  value={winStartHour}
                  onChange={(e) => setWinStartHour(Number(e.target.value))}
                  className={selectMiniCls}
                >
                  {HOURS_12.map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </select>
                <select
                  value={winStartMin}
                  onChange={(e) => setWinStartMin(Number(e.target.value))}
                  className={selectMiniCls}
                >
                  {MINUTES_STEP.map((m) => (
                    <option key={m} value={m}>{String(m).padStart(2, '0')}</option>
                  ))}
                </select>
                <select
                  value={winStartMeridiem}
                  onChange={(e) => setWinStartMeridiem(e.target.value as Meridiem)}
                  className={selectMiniCls}
                >
                  <option value="AM">AM</option>
                  <option value="PM">PM</option>
                </select>
                <span className="text-xs font-bold px-0.5">to</span>
                <select
                  value={winEndHour}
                  onChange={(e) => setWinEndHour(Number(e.target.value))}
                  className={selectMiniCls}
                >
                  {HOURS_12.map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </select>
                <select
                  value={winEndMin}
                  onChange={(e) => setWinEndMin(Number(e.target.value))}
                  className={selectMiniCls}
                >
                  {MINUTES_STEP.map((m) => (
                    <option key={m} value={m}>{String(m).padStart(2, '0')}</option>
                  ))}
                </select>
                <select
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

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/70">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-semibold text-[#5D554A] hover:text-[#1F1D1A] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || expired}
              className="px-5 py-2.5 bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] disabled:opacity-55 text-white text-sm font-semibold rounded-xl shadow-sm cursor-pointer"
            >
              {saving ? 'Saving Changes...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
