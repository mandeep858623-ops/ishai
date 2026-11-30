import QRCode from 'qrcode';
import {
  QRCodeReader,
  BinaryBitmap,
  HybridBinarizer,
  RGBLuminanceSource,
} from '@zxing/library';
import { jsPDF } from 'jspdf';
import JSZip from 'jszip';

// ============================================================================
// Types
// ============================================================================

export type QrContentType =
  | 'url'
  | 'text'
  | 'email'
  | 'phone'
  | 'sms'
  | 'wifi'
  | 'vcard'
  | 'whatsapp'
  | 'location'
  | 'calendar'
  | 'pdf'
  | 'social';

export type QrCornerStyle = 'square' | 'rounded' | 'dots';
export type QrEyeStyle = 'square' | 'rounded' | 'circle';
export type QrErrorCorrection = 'L' | 'M' | 'Q' | 'H';

export interface QrCustomization {
  fgColor: string;
  fgGradientEnabled: boolean;
  fgGradientColor: string;
  bgColor: string;
  bgTransparent: boolean;
  size: number; // export pixel size (256..2048)
  margin: number; // quiet zone modules (0..8)
  cornerStyle: QrCornerStyle;
  eyeStyle: QrEyeStyle;
  errorCorrection: QrErrorCorrection;
  logoDataUrl?: string | null;
  logoScale: number; // 0.14 .. 0.28
  title?: string;
  description?: string;
}

export interface QrFormValues {
  // URL / PDF
  url: string;
  // Plain text
  text: string;
  // Email
  emailTo: string;
  emailSubject: string;
  emailBody: string;
  // Phone
  phone: string;
  // SMS
  smsPhone: string;
  smsMessage: string;
  // Wi-Fi
  wifiSsid: string;
  wifiPassword: string;
  wifiEncryption: 'WPA' | 'WEP' | 'nopass';
  wifiHidden: boolean;
  // vCard
  vcardFirstName: string;
  vcardLastName: string;
  vcardOrg: string;
  vcardTitle: string;
  vcardPhone: string;
  vcardEmail: string;
  vcardUrl: string;
  vcardAddress: string;
  // WhatsApp
  waPhone: string;
  waMessage: string;
  // Location
  latitude: string;
  longitude: string;
  locationLabel: string;
  // Calendar
  eventTitle: string;
  eventStart: string;
  eventEnd: string;
  eventLocation: string;
  eventDescription: string;
  // Social
  socialPlatform: 'instagram' | 'youtube' | 'twitter' | 'linkedin' | 'github' | 'tiktok' | 'custom';
  socialHandleOrUrl: string;
}

export interface QrTemplatePreset {
  id: string;
  name: string;
  category: string;
  contentType: QrContentType;
  description: string;
  defaultForm: Partial<QrFormValues>;
  customization: Partial<QrCustomization>;
}

export interface QrReadabilityReport {
  readable: boolean;
  decodedText: string | null;
  exactMatch: boolean;
  message: string;
}

export interface QrAnalysisInfo {
  detectedType: string;
  summary: string;
  byteLength: number;
  charLength: number;
  isUrl: boolean;
  actionableUrl: string | null;
}

export const DEFAULT_QR_CUSTOMIZATION: QrCustomization = {
  fgColor: '#0f172a',
  fgGradientEnabled: false,
  fgGradientColor: '#2563eb',
  bgColor: '#ffffff',
  bgTransparent: false,
  size: 512,
  margin: 4,
  cornerStyle: 'square',
  eyeStyle: 'square',
  errorCorrection: 'M',
  logoDataUrl: null,
  logoScale: 0.2,
  title: '',
  description: '',
};

export const DEFAULT_QR_FORM: QrFormValues = {
  url: 'https://example.com',
  text: '',
  emailTo: '',
  emailSubject: '',
  emailBody: '',
  phone: '',
  smsPhone: '',
  smsMessage: '',
  wifiSsid: '',
  wifiPassword: '',
  wifiEncryption: 'WPA',
  wifiHidden: false,
  vcardFirstName: '',
  vcardLastName: '',
  vcardOrg: '',
  vcardTitle: '',
  vcardPhone: '',
  vcardEmail: '',
  vcardUrl: '',
  vcardAddress: '',
  waPhone: '',
  waMessage: '',
  latitude: '',
  longitude: '',
  locationLabel: '',
  eventTitle: '',
  eventStart: '',
  eventEnd: '',
  eventLocation: '',
  eventDescription: '',
  socialPlatform: 'instagram',
  socialHandleOrUrl: '',
};

export const QR_TEMPLATES: QrTemplatePreset[] = [
  {
    id: 'tpl_business_card',
    name: 'Executive Business Card',
    category: 'Business cards',
    contentType: 'vcard',
    description: 'Clean navy slate vCard QR with rounded corners for networking and printed cards.',
    defaultForm: {
      vcardFirstName: 'Alex',
      vcardLastName: 'Morgan',
      vcardOrg: 'Studio Labs',
      vcardTitle: 'Product Lead',
      vcardPhone: '+1-555-0148',
      vcardEmail: 'alex@example.com',
      vcardUrl: 'https://example.com',
    },
    customization: {
      fgColor: '#0f172a',
      fgGradientEnabled: true,
      fgGradientColor: '#1d4ed8',
      bgColor: '#ffffff',
      cornerStyle: 'rounded',
      eyeStyle: 'rounded',
      errorCorrection: 'H',
      title: 'Alex Morgan',
      description: 'Product Lead · Scan to save contact',
    },
  },
  {
    id: 'tpl_school_project',
    name: 'School Project Poster',
    category: 'School projects',
    contentType: 'url',
    description: 'High-contrast emerald badge style ideal for science fair boards and class slides.',
    defaultForm: { url: 'https://example.edu/science-project' },
    customization: {
      fgColor: '#065f46',
      fgGradientEnabled: true,
      fgGradientColor: '#0d9488',
      bgColor: '#f8fafc',
      cornerStyle: 'rounded',
      eyeStyle: 'rounded',
      title: 'Science Fair Project',
      description: 'Scan for full research data & citations',
    },
  },
  {
    id: 'tpl_event_invite',
    name: 'Event Invitation Pass',
    category: 'Event invitations',
    contentType: 'calendar',
    description: 'Add-to-calendar QR with deep plum gradient and dotted modules for invitations.',
    defaultForm: {
      eventTitle: 'Annual Design Showcase',
      eventLocation: 'Grand Hall, Building 4',
      eventDescription: 'Doors open at 6:00 PM',
    },
    customization: {
      fgColor: '#4c1d95',
      fgGradientEnabled: true,
      fgGradientColor: '#be185d',
      bgColor: '#fffbeb',
      cornerStyle: 'dots',
      eyeStyle: 'circle',
      title: 'Annual Showcase',
      description: 'Scan to add event to your calendar',
    },
  },
  {
    id: 'tpl_website_promo',
    name: 'Website Promotion',
    category: 'Website promotion',
    contentType: 'url',
    description: 'Bold royal-blue QR optimised for flyers, store windows, and packaging.',
    defaultForm: { url: 'https://example.com/offer' },
    customization: {
      fgColor: '#1e3a8a',
      fgGradientEnabled: true,
      fgGradientColor: '#2563eb',
      bgColor: '#ffffff',
      cornerStyle: 'square',
      eyeStyle: 'rounded',
      title: 'Visit Our Website',
      description: 'example.com',
    },
  },
  {
    id: 'tpl_wifi_share',
    name: 'Guest Wi-Fi Card',
    category: 'Wi-Fi sharing',
    contentType: 'wifi',
    description: 'Print-ready Wi-Fi QR card so guests connect in one tap without typing passwords.',
    defaultForm: {
      wifiSsid: 'GuestNetwork',
      wifiEncryption: 'WPA',
      wifiPassword: 'ChangeMe123',
      wifiHidden: false,
    },
    customization: {
      fgColor: '#0f172a',
      fgGradientEnabled: false,
      bgColor: '#f1f5f9',
      cornerStyle: 'rounded',
      eyeStyle: 'circle',
      title: 'Guest Wi-Fi',
      description: 'Point camera to join network automatically',
    },
  },
  {
    id: 'tpl_contact_info',
    name: 'Direct Contact Badge',
    category: 'Contact information',
    contentType: 'whatsapp',
    description: 'Instant WhatsApp message QR for customer support desks and storefronts.',
    defaultForm: { waPhone: '+15550199', waMessage: 'Hello! I scanned your QR code.' },
    customization: {
      fgColor: '#064e3b',
      fgGradientEnabled: true,
      fgGradientColor: '#16a34a',
      bgColor: '#ffffff',
      cornerStyle: 'rounded',
      eyeStyle: 'rounded',
      title: 'Message Us',
      description: 'Scan to open chat',
    },
  },
  {
    id: 'tpl_social_media',
    name: 'Social Media Follow',
    category: 'Social media',
    contentType: 'social',
    description: 'Vibrant magenta-violet gradient built for Instagram, YouTube, or TikTok bios.',
    defaultForm: { socialPlatform: 'instagram', socialHandleOrUrl: '@yourhandle' },
    customization: {
      fgColor: '#7c3aed',
      fgGradientEnabled: true,
      fgGradientColor: '#db2777',
      bgColor: '#ffffff',
      cornerStyle: 'dots',
      eyeStyle: 'rounded',
      title: 'Follow Us',
      description: '@yourhandle',
    },
  },
  {
    id: 'tpl_portfolio',
    name: 'Personal Portfolio',
    category: 'Personal portfolios',
    contentType: 'url',
    description: 'Minimalist monochrome design tailored for resumes, CVs, and creative portfolios.',
    defaultForm: { url: 'https://portfolio.example.com' },
    customization: {
      fgColor: '#111827',
      fgGradientEnabled: false,
      bgColor: '#ffffff',
      cornerStyle: 'square',
      eyeStyle: 'square',
      title: 'Portfolio',
      description: 'Scan to view selected work & resume',
    },
  },
];

// ============================================================================
// Payload Builders & Validators
// ============================================================================

function normalizeHttpUrl(raw: string, label = 'Website URL'): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) throw new Error(`${label} is required.`);
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error(`Invalid ${label.toLowerCase()}. Enter a valid web address like https://example.com.`);
  }
  if (!parsed.hostname || !parsed.hostname.includes('.')) {
    throw new Error(`Please enter a full domain name for ${label.toLowerCase()} (e.g. example.com).`);
  }
  return parsed.toString();
}

function escapeWifiField(val: string): string {
  return (val || '').replace(/([\\;,:"])/g, '\\$1');
}

function formatIcsDate(localIso: string): string {
  if (!localIso) {
    const now = new Date();
    return now.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  }
  const d = new Date(localIso);
  if (Number.isNaN(d.getTime())) {
    throw new Error('Invalid calendar date/time format.');
  }
  return d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
}

export function buildQrPayload(
  contentType: QrContentType,
  form: QrFormValues
): { payload: string; displayLabel: string } {
  switch (contentType) {
    case 'url': {
      const normalized = normalizeHttpUrl(form.url, 'Website URL');
      return { payload: normalized, displayLabel: normalized };
    }
    case 'pdf': {
      const normalized = normalizeHttpUrl(form.url, 'PDF Document Link');
      return { payload: normalized, displayLabel: normalized };
    }
    case 'text': {
      const txt = (form.text || '').trim();
      if (!txt) throw new Error('Enter some text to encode into the QR code.');
      return { payload: txt, displayLabel: txt.slice(0, 60) };
    }
    case 'email': {
      const to = (form.emailTo || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
        throw new Error('Enter a valid recipient email address.');
      }
      const params = new URLSearchParams();
      if (form.emailSubject.trim()) params.set('subject', form.emailSubject.trim());
      if (form.emailBody.trim()) params.set('body', form.emailBody.trim());
      const qs = params.toString();
      return {
        payload: qs ? `mailto:${to}?${qs}` : `mailto:${to}`,
        displayLabel: to,
      };
    }
    case 'phone': {
      const clean = (form.phone || '').replace(/[^\d+]/g, '');
      if (clean.replace(/\D/g, '').length < 5) {
        throw new Error('Enter a valid phone number (at least 5 digits).');
      }
      return { payload: `tel:${clean}`, displayLabel: clean };
    }
    case 'sms': {
      const clean = (form.smsPhone || '').replace(/[^\d+]/g, '');
      if (clean.replace(/\D/g, '').length < 5) {
        throw new Error('Enter a valid recipient phone number for SMS.');
      }
      const msg = (form.smsMessage || '').trim();
      return {
        payload: `SMSTO:${clean}:${msg}`,
        displayLabel: `SMS to ${clean}`,
      };
    }
    case 'wifi': {
      const ssid = (form.wifiSsid || '').trim();
      if (!ssid) throw new Error('Wi-Fi Network Name (SSID) is required.');
      if (form.wifiEncryption !== 'nopass' && !form.wifiPassword) {
        throw new Error('Enter the Wi-Fi password or select "No Password (Open)".');
      }
      const passPart =
        form.wifiEncryption === 'nopass' ? '' : `P:${escapeWifiField(form.wifiPassword)};`;
      const hiddenPart = form.wifiHidden ? 'H:true;' : '';
      return {
        payload: `WIFI:T:${form.wifiEncryption};S:${escapeWifiField(ssid)};${passPart}${hiddenPart};`,
        displayLabel: `Wi-Fi: ${ssid}`,
      };
    }
    case 'vcard': {
      const first = (form.vcardFirstName || '').trim();
      const last = (form.vcardLastName || '').trim();
      const fullName = `${first} ${last}`.trim();
      if (!fullName) throw new Error('Enter at least a first or last name for the contact card.');
      const lines = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `N:${last};${first};;;`,
        `FN:${fullName}`,
      ];
      if (form.vcardOrg.trim()) lines.push(`ORG:${form.vcardOrg.trim()}`);
      if (form.vcardTitle.trim()) lines.push(`TITLE:${form.vcardTitle.trim()}`);
      if (form.vcardPhone.trim()) lines.push(`TEL;TYPE=CELL:${form.vcardPhone.trim()}`);
      if (form.vcardEmail.trim()) lines.push(`EMAIL:${form.vcardEmail.trim()}`);
      if (form.vcardUrl.trim()) lines.push(`URL:${normalizeHttpUrl(form.vcardUrl, 'Contact Website')}`);
      if (form.vcardAddress.trim()) lines.push(`ADR;TYPE=HOME:;;${form.vcardAddress.trim()};;;;`);
      lines.push('END:VCARD');
      return { payload: lines.join('\n'), displayLabel: fullName };
    }
    case 'whatsapp': {
      const digits = (form.waPhone || '').replace(/\D/g, '');
      if (digits.length < 7) {
        throw new Error('Enter a valid WhatsApp phone number including country code (digits only or +code).');
      }
      const text = (form.waMessage || '').trim();
      const url = text
        ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
        : `https://wa.me/${digits}`;
      return { payload: url, displayLabel: `WhatsApp +${digits}` };
    }
    case 'location': {
      const lat = parseFloat(form.latitude);
      const lng = parseFloat(form.longitude);
      if (Number.isNaN(lat) || lat < -90 || lat > 90) {
        throw new Error('Latitude must be a number between -90 and 90.');
      }
      if (Number.isNaN(lng) || lng < -180 || lng > 180) {
        throw new Error('Longitude must be a number between -180 and 180.');
      }
      const q = form.locationLabel.trim()
        ? `?q=${encodeURIComponent(form.locationLabel.trim())}`
        : `?q=${lat},${lng}`;
      return {
        payload: `geo:${lat},${lng}${q}`,
        displayLabel: form.locationLabel.trim() || `${lat}, ${lng}`,
      };
    }
    case 'calendar': {
      const title = (form.eventTitle || '').trim();
      if (!title) throw new Error('Event title is required.');
      const dtStart = formatIcsDate(form.eventStart);
      const dtEnd = form.eventEnd ? formatIcsDate(form.eventEnd) : dtStart;
      const lines = [
        'BEGIN:VEVENT',
        `SUMMARY:${title}`,
        `DTSTART:${dtStart}`,
        `DTEND:${dtEnd}`,
      ];
      if (form.eventLocation.trim()) lines.push(`LOCATION:${form.eventLocation.trim()}`);
      if (form.eventDescription.trim()) lines.push(`DESCRIPTION:${form.eventDescription.trim()}`);
      lines.push('END:VEVENT');
      return { payload: lines.join('\n'), displayLabel: title };
    }
    case 'social': {
      const raw = (form.socialHandleOrUrl || '').trim();
      if (!raw) throw new Error('Enter a social media handle or full profile URL.');
      if (/^https?:\/\//i.test(raw)) {
        const url = normalizeHttpUrl(raw, 'Social Profile URL');
        return { payload: url, displayLabel: url };
      }
      const handle = raw.replace(/^@+/, '');
      const baseMap: Record<string, string> = {
        instagram: `https://instagram.com/${handle}`,
        youtube: `https://youtube.com/@${handle}`,
        twitter: `https://x.com/${handle}`,
        linkedin: `https://linkedin.com/in/${handle}`,
        github: `https://github.com/${handle}`,
        tiktok: `https://tiktok.com/@${handle}`,
        custom: normalizeHttpUrl(raw, 'Social Profile URL'),
      };
      const finalUrl = baseMap[form.socialPlatform] || baseMap.custom;
      return { payload: finalUrl, displayLabel: `${form.socialPlatform}: @${handle}` };
    }
  }
}

// ============================================================================
// Finder Eye Detection Helpers
// ============================================================================

function isInFinderPattern(row: number, col: number, count: number): boolean {
  const inTopLeft = row < 7 && col < 7;
  const inTopRight = row < 7 && col >= count - 7;
  const inBottomLeft = row >= count - 7 && col < 7;
  return inTopLeft || inTopRight || inBottomLeft;
}

function getFinderOrigins(count: number): Array<{ r: number; c: number }> {
  return [
    { r: 0, c: 0 },
    { r: 0, c: count - 7 },
    { r: count - 7, c: 0 },
  ];
}

// ============================================================================
// Custom Canvas & SVG Renderer (Supports Gradients, Shapes, Transparency, Logo, Caption)
// ============================================================================

export async function renderQrToCanvas(
  canvas: HTMLCanvasElement,
  payload: string,
  custom: QrCustomization,
  options?: { forceOpaqueBg?: boolean; exportSize?: number; includeCaption?: boolean }
): Promise<{ width: number; height: number; matrixSize: number }> {
  const qr = QRCode.create(payload, { errorCorrectionLevel: custom.errorCorrection });
  const moduleCount = qr.modules.size;
  const margin = Math.max(0, Math.min(8, Math.round(custom.margin)));
  const totalModules = moduleCount + margin * 2;

  const qrPixelSize = options?.exportSize || custom.size || 512;
  const hasTitle = Boolean(options?.includeCaption && custom.title?.trim());
  const hasDesc = Boolean(options?.includeCaption && custom.description?.trim());
  const captionHeight = hasTitle || hasDesc ? Math.round(qrPixelSize * (hasTitle && hasDesc ? 0.19 : 0.13)) : 0;

  canvas.width = qrPixelSize;
  canvas.height = qrPixelSize + captionHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Background
  if (!custom.bgTransparent || options?.forceOpaqueBg) {
    ctx.fillStyle = custom.bgColor || '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  const cell = qrPixelSize / totalModules;

  // Foreground fill (solid or gradient)
  let fgStyle: string | CanvasGradient = custom.fgColor || '#0f172a';
  if (custom.fgGradientEnabled && custom.fgGradientColor) {
    const grad = ctx.createLinearGradient(0, 0, qrPixelSize, qrPixelSize);
    grad.addColorStop(0, custom.fgColor || '#0f172a');
    grad.addColorStop(1, custom.fgGradientColor);
    fgStyle = grad;
  }

  // Logo exclusion zone in modules if logo is set
  const hasLogo = Boolean(custom.logoDataUrl);
  const logoRatio = Math.min(0.28, Math.max(0.14, custom.logoScale || 0.2));
  const logoHalfModules = hasLogo ? (moduleCount * logoRatio) / 2 + 0.6 : 0;
  const centerModule = moduleCount / 2;

  ctx.fillStyle = fgStyle;

  // 1. Draw data modules (excluding 7x7 finder zones and logo center)
  for (let r = 0; r < moduleCount; r++) {
    for (let c = 0; c < moduleCount; c++) {
      if (!qr.modules.get(r, c)) continue;
      if (isInFinderPattern(r, c, moduleCount)) continue;
      if (
        hasLogo &&
        Math.abs(r + 0.5 - centerModule) < logoHalfModules &&
        Math.abs(c + 0.5 - centerModule) < logoHalfModules
      ) {
        continue;
      }

      const x = (c + margin) * cell;
      const y = (r + margin) * cell;

      if (custom.cornerStyle === 'dots') {
        ctx.beginPath();
        ctx.arc(x + cell / 2, y + cell / 2, cell * 0.43, 0, Math.PI * 2);
        ctx.fill();
      } else if (custom.cornerStyle === 'rounded') {
        const radius = cell * 0.34;
        ctx.beginPath();
        ctx.roundRect(x + 0.2, y + 0.2, cell - 0.4, cell - 0.4, radius);
        ctx.fill();
      } else {
        ctx.fillRect(x, y, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }

  // 2. Draw 3 finder eyes with custom eyeStyle
  for (const origin of getFinderOrigins(moduleCount)) {
    const ox = (origin.c + margin) * cell;
    const oy = (origin.r + margin) * cell;
    const outerSize = 7 * cell;
    const innerHoleSize = 5 * cell;
    const centerDotSize = 3 * cell;

    ctx.fillStyle = fgStyle;
    if (custom.eyeStyle === 'circle') {
      ctx.beginPath();
      ctx.arc(ox + outerSize / 2, oy + outerSize / 2, outerSize / 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (custom.eyeStyle === 'rounded') {
      ctx.beginPath();
      ctx.roundRect(ox, oy, outerSize, outerSize, cell * 1.6);
      ctx.fill();
    } else {
      ctx.fillRect(ox, oy, outerSize, outerSize);
    }

    // Cutout ring
    if (custom.bgTransparent && !options?.forceOpaqueBg) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = '#000000';
      if (custom.eyeStyle === 'circle') {
        ctx.beginPath();
        ctx.arc(ox + outerSize / 2, oy + outerSize / 2, innerHoleSize / 2, 0, Math.PI * 2);
        ctx.fill();
      } else if (custom.eyeStyle === 'rounded') {
        ctx.beginPath();
        ctx.roundRect(ox + cell, oy + cell, innerHoleSize, innerHoleSize, cell * 1.1);
        ctx.fill();
      } else {
        ctx.fillRect(ox + cell, oy + cell, innerHoleSize, innerHoleSize);
      }
      ctx.restore();
    } else {
      ctx.fillStyle = custom.bgColor || '#ffffff';
      if (custom.eyeStyle === 'circle') {
        ctx.beginPath();
        ctx.arc(ox + outerSize / 2, oy + outerSize / 2, innerHoleSize / 2, 0, Math.PI * 2);
        ctx.fill();
      } else if (custom.eyeStyle === 'rounded') {
        ctx.beginPath();
        ctx.roundRect(ox + cell, oy + cell, innerHoleSize, innerHoleSize, cell * 1.1);
        ctx.fill();
      } else {
        ctx.fillRect(ox + cell, oy + cell, innerHoleSize, innerHoleSize);
      }
    }

    // Center 3x3 eye dot
    ctx.fillStyle = fgStyle;
    if (custom.eyeStyle === 'circle') {
      ctx.beginPath();
      ctx.arc(ox + outerSize / 2, oy + outerSize / 2, centerDotSize / 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (custom.eyeStyle === 'rounded') {
      ctx.beginPath();
      ctx.roundRect(ox + 2 * cell, oy + 2 * cell, centerDotSize, centerDotSize, cell * 0.75);
      ctx.fill();
    } else {
      ctx.fillRect(ox + 2 * cell, oy + 2 * cell, centerDotSize, centerDotSize);
    }
  }

  // 3. Draw optional centre logo
  if (custom.logoDataUrl) {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Invalid logo image'));
        el.src = custom.logoDataUrl!;
      });
      const logoSizePx = (moduleCount * cell) * logoRatio;
      const lx = (qrPixelSize - logoSizePx) / 2;
      const ly = (qrPixelSize - logoSizePx) / 2;
      const pad = Math.max(4, logoSizePx * 0.12);

      ctx.fillStyle = custom.bgTransparent && !options?.forceOpaqueBg ? '#ffffff' : custom.bgColor || '#ffffff';
      ctx.beginPath();
      ctx.roundRect(lx - pad, ly - pad, logoSizePx + pad * 2, logoSizePx + pad * 2, 10);
      ctx.fill();

      ctx.drawImage(img, lx, ly, logoSizePx, logoSizePx);
    } catch {
      // Skip logo if invalid
    }
  }

  // 4. Optional Title & Description caption
  if (captionHeight > 0) {
    const centerX = qrPixelSize / 2;
    let textY = qrPixelSize + Math.round(qrPixelSize * 0.035);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = custom.fgColor || '#0f172a';
    if (hasTitle && custom.title) {
      const titleFontPx = Math.max(14, Math.round(qrPixelSize * 0.045));
      ctx.font = `700 ${titleFontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillText(custom.title.trim().slice(0, 48), centerX, textY);
      textY += Math.round(titleFontPx * 1.3);
    }
    if (hasDesc && custom.description) {
      const descFontPx = Math.max(11, Math.round(qrPixelSize * 0.03));
      ctx.font = `400 ${descFontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.globalAlpha = 0.78;
      ctx.fillText(custom.description.trim().slice(0, 68), centerX, textY);
      ctx.globalAlpha = 1;
    }
  }

  return { width: canvas.width, height: canvas.height, matrixSize: moduleCount };
}

export function renderQrToSvgString(
  payload: string,
  custom: QrCustomization,
  options?: { exportSize?: number; includeCaption?: boolean }
): string {
  const qr = QRCode.create(payload, { errorCorrectionLevel: custom.errorCorrection });
  const moduleCount = qr.modules.size;
  const margin = Math.max(0, Math.min(8, Math.round(custom.margin)));
  const totalModules = moduleCount + margin * 2;
  const qrSize = options?.exportSize || custom.size || 512;

  const hasTitle = Boolean(options?.includeCaption && custom.title?.trim());
  const hasDesc = Boolean(options?.includeCaption && custom.description?.trim());
  const captionH = hasTitle || hasDesc ? Math.round(qrSize * (hasTitle && hasDesc ? 0.19 : 0.13)) : 0;
  const totalH = qrSize + captionH;
  const cell = qrSize / totalModules;

  const fgFill = custom.fgGradientEnabled ? 'url(#qrFgGrad)' : custom.fgColor;
  const hasLogo = Boolean(custom.logoDataUrl);
  const logoRatio = Math.min(0.28, Math.max(0.14, custom.logoScale || 0.2));
  const logoHalfModules = hasLogo ? (moduleCount * logoRatio) / 2 + 0.6 : 0;
  const centerModule = moduleCount / 2;

  const shapes: string[] = [];

  for (let r = 0; r < moduleCount; r++) {
    for (let c = 0; c < moduleCount; c++) {
      if (!qr.modules.get(r, c)) continue;
      if (isInFinderPattern(r, c, moduleCount)) continue;
      if (
        hasLogo &&
        Math.abs(r + 0.5 - centerModule) < logoHalfModules &&
        Math.abs(c + 0.5 - centerModule) < logoHalfModules
      ) {
        continue;
      }

      const x = ((c + margin) * cell).toFixed(2);
      const y = ((r + margin) * cell).toFixed(2);
      const cs = cell.toFixed(2);

      if (custom.cornerStyle === 'dots') {
        const cx = ((c + margin + 0.5) * cell).toFixed(2);
        const cy = ((r + margin + 0.5) * cell).toFixed(2);
        const rad = (cell * 0.43).toFixed(2);
        shapes.push(`<circle cx="${cx}" cy="${cy}" r="${rad}" fill="${fgFill}" />`);
      } else if (custom.cornerStyle === 'rounded') {
        const rx = (cell * 0.34).toFixed(2);
        shapes.push(`<rect x="${x}" y="${y}" width="${cs}" height="${cs}" rx="${rx}" fill="${fgFill}" />`);
      } else {
        shapes.push(`<rect x="${x}" y="${y}" width="${cs}" height="${cs}" fill="${fgFill}" />`);
      }
    }
  }

  // Finder eyes using SVG mask for transparency support
  const eyeDefs: string[] = [];
  getFinderOrigins(moduleCount).forEach((origin, i) => {
    const ox = (origin.c + margin) * cell;
    const oy = (origin.r + margin) * cell;
    const outer = 7 * cell;
    const inner = 5 * cell;
    const dot = 3 * cell;

    let outerEl = '';
    let innerEl = '';
    let dotEl = '';

    if (custom.eyeStyle === 'circle') {
      const cx = (ox + outer / 2).toFixed(2);
      const cy = (oy + outer / 2).toFixed(2);
      outerEl = `<circle cx="${cx}" cy="${cy}" r="${(outer / 2).toFixed(2)}" fill="white" />`;
      innerEl = `<circle cx="${cx}" cy="${cy}" r="${(inner / 2).toFixed(2)}" fill="black" />`;
      dotEl = `<circle cx="${cx}" cy="${cy}" r="${(dot / 2).toFixed(2)}" fill="${fgFill}" />`;
    } else if (custom.eyeStyle === 'rounded') {
      outerEl = `<rect x="${ox.toFixed(2)}" y="${oy.toFixed(2)}" width="${outer.toFixed(2)}" height="${outer.toFixed(2)}" rx="${(cell * 1.6).toFixed(2)}" fill="white" />`;
      innerEl = `<rect x="${(ox + cell).toFixed(2)}" y="${(oy + cell).toFixed(2)}" width="${inner.toFixed(2)}" height="${inner.toFixed(2)}" rx="${(cell * 1.1).toFixed(2)}" fill="black" />`;
      dotEl = `<rect x="${(ox + 2 * cell).toFixed(2)}" y="${(oy + 2 * cell).toFixed(2)}" width="${dot.toFixed(2)}" height="${dot.toFixed(2)}" rx="${(cell * 0.75).toFixed(2)}" fill="${fgFill}" />`;
    } else {
      outerEl = `<rect x="${ox.toFixed(2)}" y="${oy.toFixed(2)}" width="${outer.toFixed(2)}" height="${outer.toFixed(2)}" fill="white" />`;
      innerEl = `<rect x="${(ox + cell).toFixed(2)}" y="${(oy + cell).toFixed(2)}" width="${inner.toFixed(2)}" height="${inner.toFixed(2)}" fill="black" />`;
      dotEl = `<rect x="${(ox + 2 * cell).toFixed(2)}" y="${(oy + 2 * cell).toFixed(2)}" width="${dot.toFixed(2)}" height="${dot.toFixed(2)}" fill="${fgFill}" />`;
    }

    eyeDefs.push(`<mask id="eyeMask${i}">${outerEl}${innerEl}</mask>`);
    shapes.push(`<rect x="${ox.toFixed(2)}" y="${oy.toFixed(2)}" width="${outer.toFixed(2)}" height="${outer.toFixed(2)}" fill="${fgFill}" mask="url(#eyeMask${i})" />`);
    shapes.push(dotEl);
  });

  const gradDef = custom.fgGradientEnabled
    ? `<linearGradient id="qrFgGrad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${custom.fgColor}"/><stop offset="100%" stop-color="${custom.fgGradientColor}"/></linearGradient>`
    : '';

  const bgRect = custom.bgTransparent
    ? ''
    : `<rect width="${qrSize}" height="${totalH}" fill="${custom.bgColor}" />`;

  let logoMarkup = '';
  if (custom.logoDataUrl) {
    const logoSizePx = moduleCount * cell * logoRatio;
    const lx = (qrSize - logoSizePx) / 2;
    const ly = (qrSize - logoSizePx) / 2;
    const pad = Math.max(4, logoSizePx * 0.12);
    const padBg = custom.bgTransparent ? '#ffffff' : custom.bgColor;
    logoMarkup = `<rect x="${(lx - pad).toFixed(2)}" y="${(ly - pad).toFixed(2)}" width="${(logoSizePx + pad * 2).toFixed(2)}" height="${(logoSizePx + pad * 2).toFixed(2)}" rx="10" fill="${padBg}" /><image href="${custom.logoDataUrl}" x="${lx.toFixed(2)}" y="${ly.toFixed(2)}" width="${logoSizePx.toFixed(2)}" height="${logoSizePx.toFixed(2)}" preserveAspectRatio="xMidYMid meet" />`;
  }

  let captionMarkup = '';
  if (captionH > 0) {
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    let textY = qrSize + Math.round(qrSize * 0.06);
    if (hasTitle && custom.title) {
      const fs = Math.max(14, Math.round(qrSize * 0.045));
      captionMarkup += `<text x="${qrSize / 2}" y="${textY}" text-anchor="middle" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-weight="700" font-size="${fs}" fill="${custom.fgColor}">${esc(custom.title.trim().slice(0, 48))}</text>`;
      textY += Math.round(fs * 1.3);
    }
    if (hasDesc && custom.description) {
      const fs = Math.max(11, Math.round(qrSize * 0.03));
      captionMarkup += `<text x="${qrSize / 2}" y="${textY}" text-anchor="middle" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-size="${fs}" opacity="0.78" fill="${custom.fgColor}">${esc(custom.description.trim().slice(0, 68))}</text>`;
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${qrSize}" height="${totalH}" viewBox="0 0 ${qrSize} ${totalH}"><defs>${gradDef}${eyeDefs.join('')}</defs>${bgRect}${shapes.join('')}${logoMarkup}${captionMarkup}</svg>`;
}

// ============================================================================
// Post-Customization Readability Verification (Actual ZXing Decode Test)
// ============================================================================

export function decodeQrFromCanvasPixels(canvas: HTMLCanvasElement): string | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const { width, height } = canvas;
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  // Convert RGBA to packed ARGB int32 luminances array expected by @zxing/library RGBLuminanceSource
  const luminances = new Uint8ClampedArray(width * height);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const a = data[i + 3];
    if (a === 0) {
      // Composite transparent pixel against white backing
      luminances[p] = 255;
    } else {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      luminances[p] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    }
  }

  const reader = new QRCodeReader();
  const source = new RGBLuminanceSource(luminances, width, height);
  const bitmap = new BinaryBitmap(new HybridBinarizer(source));
  try {
    const result = reader.decode(bitmap);
    return result?.getText() || null;
  } catch {
    return null;
  }
}

export async function validateQrReadability(
  payload: string,
  custom: QrCustomization
): Promise<QrReadabilityReport> {
  const offscreen = document.createElement('canvas');
  // Test against a white backing canvas so transparent QRs decode reliably on light paper/screens
  await renderQrToCanvas(offscreen, payload, custom, {
    forceOpaqueBg: custom.bgTransparent,
    exportSize: 400,
    includeCaption: false,
  });

  const decoded = decodeQrFromCanvasPixels(offscreen);
  if (decoded === payload) {
    return {
      readable: true,
      decodedText: decoded,
      exactMatch: true,
      message: 'Verified Scannable — QR decoded back to the exact encoded payload.',
    };
  }
  if (decoded) {
    return {
      readable: true,
      decodedText: decoded,
      exactMatch: false,
      message: 'Scannable — QR decoded successfully.',
    };
  }
  return {
    readable: false,
    decodedText: null,
    exactMatch: false,
    message:
      'Low Scannability Warning — Current colours, contrast, margin, or logo size prevented clean decoding. Increase contrast, raise margin >= 2, or set Error Correction to H.',
  };
}

// ============================================================================
// QR Content Analyzer (Honest Static Payload Inspection)
// ============================================================================

export function analyzeQrContent(raw: string): QrAnalysisInfo {
  const trimmed = (raw || '').trim();
  const byteLength = new TextEncoder().encode(trimmed).length;
  const charLength = trimmed.length;

  let detectedType = 'Plain Text';
  let summary = trimmed;
  let isUrl = false;
  let actionableUrl: string | null = null;

  if (/^https?:\/\/wa\.me\//i.test(trimmed)) {
    detectedType = 'WhatsApp Chat Link';
    isUrl = true;
    actionableUrl = trimmed;
    summary = trimmed;
  } else if (/^https?:\/\/.*\.pdf(\?.*)?$/i.test(trimmed)) {
    detectedType = 'PDF Document Link';
    isUrl = true;
    actionableUrl = trimmed;
  } else if (/^https?:\/\//i.test(trimmed)) {
    detectedType = 'Website URL';
    isUrl = true;
    actionableUrl = trimmed;
  } else if (/^WIFI:/i.test(trimmed)) {
    detectedType = 'Wi-Fi Credentials';
    const ssidMatch = trimmed.match(/S:([^;]+)/);
    const encMatch = trimmed.match(/T:([^;]+)/);
    summary = `SSID: ${ssidMatch?.[1] || 'Unknown'} (${encMatch?.[1] || 'WPA'})`;
  } else if (/^BEGIN:VCARD/i.test(trimmed)) {
    detectedType = 'Contact Card (vCard)';
    const fnMatch = trimmed.match(/FN:([^\r\n]+)/i);
    summary = fnMatch ? `Contact: ${fnMatch[1].trim()}` : 'vCard Contact';
  } else if (/^BEGIN:VEVENT/i.test(trimmed)) {
    detectedType = 'Calendar Event';
    const sumMatch = trimmed.match(/SUMMARY:([^\r\n]+)/i);
    summary = sumMatch ? `Event: ${sumMatch[1].trim()}` : 'Calendar Event';
  } else if (/^mailto:/i.test(trimmed)) {
    detectedType = 'Email Address';
    summary = trimmed.replace(/^mailto:/i, '').split('?')[0];
  } else if (/^tel:/i.test(trimmed)) {
    detectedType = 'Phone Number';
    summary = trimmed.replace(/^tel:/i, '');
  } else if (/^(SMSTO:|sms:)/i.test(trimmed)) {
    detectedType = 'SMS Message';
  } else if (/^geo:/i.test(trimmed)) {
    detectedType = 'Location Coordinates';
  }

  return {
    detectedType,
    summary,
    byteLength,
    charLength,
    isUrl,
    actionableUrl,
  };
}

// ============================================================================
// Download & Export (PNG, SVG, JPEG, PDF, Print-Friendly, Bulk ZIP)
// ============================================================================

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

export async function exportQrFile(
  payload: string,
  custom: QrCustomization,
  format: 'png' | 'svg' | 'jpeg' | 'pdf',
  filenameBase = 'qr-code',
  includeCaption = true
): Promise<void> {
  const safeBase = (filenameBase || 'qr-code').replace(/[^a-zA-Z0-9_-]/g, '_');

  if (format === 'svg') {
    const svgStr = renderQrToSvgString(payload, custom, {
      exportSize: custom.size,
      includeCaption,
    });
    downloadBlob(new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' }), `${safeBase}.svg`);
    return;
  }

  const canvas = document.createElement('canvas');
  await renderQrToCanvas(canvas, payload, custom, {
    forceOpaqueBg: format === 'jpeg' || format === 'pdf',
    exportSize: custom.size,
    includeCaption,
  });

  if (format === 'png') {
    const dataUrl = canvas.toDataURL('image/png');
    const blob = await fetch(dataUrl).then((r) => r.blob());
    downloadBlob(blob, `${safeBase}.png`);
    return;
  }

  if (format === 'jpeg') {
    const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
    const blob = await fetch(dataUrl).then((r) => r.blob());
    downloadBlob(blob, `${safeBase}.jpg`);
    return;
  }

  // Print-friendly PDF via jsPDF
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const pw = pdf.internal.pageSize.getWidth();
  const dataUrl = canvas.toDataURL('image/png');
  const drawSize = 320;
  const aspect = canvas.height / Math.max(1, canvas.width);
  const drawH = drawSize * aspect;
  const x = (pw - drawSize) / 2;
  const y = 90;

  pdf.addImage(dataUrl, 'PNG', x, y, drawSize, drawH);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  pdf.setTextColor(90, 95, 110);
  const summaryLines = pdf.splitTextToSize(`Encoded content: ${payload}`, pw - 120);
  pdf.text(summaryLines.slice(0, 6), 60, y + drawH + 36);

  pdf.save(`${safeBase}.pdf`);
}

export async function printQrCode(
  payload: string,
  custom: QrCustomization,
  includeCaption = true
): Promise<void> {
  const canvas = document.createElement('canvas');
  await renderQrToCanvas(canvas, payload, custom, {
    forceOpaqueBg: true,
    exportSize: 900,
    includeCaption,
  });
  const dataUrl = canvas.toDataURL('image/png');
  const html = `<!DOCTYPE html><html><head><title>Print QR Code</title><style>body{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;margin:0;font-family:system-ui,sans-serif}img{max-width:420px;height:auto}.meta{margin-top:16px;font-size:12px;color:#475569;max-width:460px;word-break:break-all;text-align:center}</style></head><body><img src="${dataUrl}" alt="QR Code"/><div class="meta">${payload
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')}</div></body></html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.srcdoc = html;
  document.body.appendChild(iframe);
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      // ignore
    }
    setTimeout(() => {
      document.body.removeChild(iframe);
    }, 60000);
  };
}

export async function generateBulkQrZip(
  rows: Array<{ label: string; payload: string }>,
  custom: QrCustomization,
  format: 'png' | 'svg',
  onProgress?: (pct: number) => void
): Promise<Blob> {
  const zip = new JSZip();
  const usedNames = new Set<string>();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    let base = (row.label || `qr_${i + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50) || `qr_${i + 1}`;
    if (usedNames.has(base)) base = `${base}_${i + 1}`;
    usedNames.add(base);

    const rowCustom: QrCustomization = {
      ...custom,
      title: custom.title || row.label,
    };

    if (format === 'svg') {
      const svg = renderQrToSvgString(row.payload, rowCustom, {
        exportSize: custom.size,
        includeCaption: Boolean(rowCustom.title),
      });
      zip.file(`${base}.svg`, svg);
    } else {
      const canvas = document.createElement('canvas');
      await renderQrToCanvas(canvas, row.payload, rowCustom, {
        exportSize: custom.size,
        includeCaption: Boolean(rowCustom.title),
      });
      const dataUrl = canvas.toDataURL('image/png');
      const base64 = dataUrl.split(',')[1];
      zip.file(`${base}.png`, base64, { base64: true });
    }
    onProgress?.(Math.round(((i + 1) / rows.length) * 100));
  }

  return await zip.generateAsync({ type: 'blob' });
}

function unescapeWifiField(val: string): string {
  return (val || '').replace(/\\([\\;,:"])/g, '$1');
}

function parseCompactIsoToLocalInput(compact: string): string {
  const m = (compact || '').trim().match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?Z?$/);
  if (!m) return '';
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] || '00'}Z`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function parsePayloadToFormValues(
  contentType: QrContentType,
  payload: string
): Partial<QrFormValues> {
  const raw = (payload || '').trim();
  if (!raw) return {};

  switch (contentType) {
    case 'url':
    case 'pdf':
      return { url: raw };
    case 'text':
      return { text: raw };
    case 'email': {
      const noScheme = raw.replace(/^mailto:/i, '');
      const [to, qs = ''] = noScheme.split('?');
      const params = new URLSearchParams(qs);
      return {
        emailTo: to || '',
        emailSubject: params.get('subject') || '',
        emailBody: params.get('body') || '',
      };
    }
    case 'phone':
      return { phone: raw.replace(/^tel:/i, '') };
    case 'sms': {
      const m = raw.match(/^(?:SMSTO:|sms:)([^:]*):?(.*)$/is);
      return {
        smsPhone: m?.[1] || '',
        smsMessage: m?.[2] || '',
      };
    }
    case 'wifi': {
      const body = raw.replace(/^WIFI:/i, '');
      const readField = (key: string) => {
        const re = new RegExp(`(?:^|;)${key}:((?:\\\\.|[^;])*)`, 'i');
        return unescapeWifiField(body.match(re)?.[1] || '');
      };
      const encRaw = readField('T').toUpperCase();
      const enc: 'WPA' | 'WEP' | 'nopass' =
        encRaw === 'WEP' ? 'WEP' : encRaw === 'NOPASS' ? 'nopass' : 'WPA';
      return {
        wifiSsid: readField('S'),
        wifiPassword: readField('P'),
        wifiEncryption: enc,
        wifiHidden: readField('H').toLowerCase() === 'true',
      };
    }
    case 'vcard': {
      const lines = raw.split(/\r?\n/);
      const getVal = (prefix: RegExp) => {
        const line = lines.find((l) => prefix.test(l));
        if (!line) return '';
        const idx = line.indexOf(':');
        return idx >= 0 ? line.slice(idx + 1).trim() : '';
      };
      const nParts = getVal(/^N[:;]/i).split(';');
      const fn = getVal(/^FN:/i);
      const last = nParts[0] || '';
      const first = nParts[1] || (last ? '' : fn);
      const adrParts = getVal(/^ADR[:;]/i).split(';');
      const addr = adrParts.slice(2).filter(Boolean).join(', ');
      return {
        vcardFirstName: first,
        vcardLastName: last,
        vcardOrg: getVal(/^ORG:/i),
        vcardTitle: getVal(/^TITLE:/i),
        vcardPhone: getVal(/^TEL[:;]/i),
        vcardEmail: getVal(/^EMAIL[:;]/i),
        vcardUrl: getVal(/^URL[:;]/i),
        vcardAddress: addr,
      };
    }
    case 'whatsapp': {
      const m = raw.match(/^https?:\/\/wa\.me\/(\d+)(?:\?(.*))?$/i);
      const params = new URLSearchParams(m?.[2] || '');
      return {
        waPhone: m?.[1] ? `+${m[1]}` : '',
        waMessage: params.get('text') || '',
      };
    }
    case 'location': {
      const m = raw.match(/^geo:([^,?]+),([^,?]+)(?:\?(.*))?$/i);
      const params = new URLSearchParams(m?.[3] || '');
      const q = params.get('q') || '';
      const lat = m?.[1] || '';
      const lng = m?.[2] || '';
      return {
        latitude: lat,
        longitude: lng,
        locationLabel: q === `${lat},${lng}` ? '' : q,
      };
    }
    case 'calendar': {
      const lines = raw.split(/\r?\n/);
      const getVal = (key: string) => {
        const line = lines.find((l) => l.toUpperCase().startsWith(`${key}:`));
        return line ? line.slice(key.length + 1).trim() : '';
      };
      return {
        eventTitle: getVal('SUMMARY'),
        eventStart: parseCompactIsoToLocalInput(getVal('DTSTART')),
        eventEnd: parseCompactIsoToLocalInput(getVal('DTEND')),
        eventLocation: getVal('LOCATION'),
        eventDescription: getVal('DESCRIPTION'),
      };
    }
    case 'social': {
      if (/instagram\.com\/([^/?]+)/i.test(raw)) {
        return { socialPlatform: 'instagram', socialHandleOrUrl: `@${raw.match(/instagram\.com\/([^/?]+)/i)![1]}` };
      }
      if (/youtube\.com\/@?([^/?]+)/i.test(raw)) {
        return { socialPlatform: 'youtube', socialHandleOrUrl: `@${raw.match(/youtube\.com\/@?([^/?]+)/i)![1]}` };
      }
      if (/(?:x|twitter)\.com\/([^/?]+)/i.test(raw)) {
        return { socialPlatform: 'twitter', socialHandleOrUrl: `@${raw.match(/(?:x|twitter)\.com\/([^/?]+)/i)![1]}` };
      }
      if (/linkedin\.com\/in\/([^/?]+)/i.test(raw)) {
        return { socialPlatform: 'linkedin', socialHandleOrUrl: raw.match(/linkedin\.com\/in\/([^/?]+)/i)![1] };
      }
      if (/github\.com\/([^/?]+)/i.test(raw)) {
        return { socialPlatform: 'github', socialHandleOrUrl: `@${raw.match(/github\.com\/([^/?]+)/i)![1]}` };
      }
      if (/tiktok\.com\/@?([^/?]+)/i.test(raw)) {
        return { socialPlatform: 'tiktok', socialHandleOrUrl: `@${raw.match(/tiktok\.com\/@?([^/?]+)/i)![1]}` };
      }
      return { socialPlatform: 'custom', socialHandleOrUrl: raw };
    }
  }
}
