// Vercel serverless function for everything about shop plans (and public sellers), in ONE function because the Hobby plan allows at most
// 12 functions per deployment. The real code is in api/_plan/ (files starting with "_" are not separate functions).
//   POST /api/plan?action=init        open an UddoktaPay payment page for a plan (signed-in Manager / Admin)
//   GET  /api/plan?action=callback    UddoktaPay sends the browser back here (&r=ipn: webhook, &r=cancel: cancelled)
//   POST /api/plan?action=sync        copy my plan end date onto my shops (signed-in Manager / Admin)
//   GET  /api/plan?action=reminders   daily reminder emails (Vercel Cron, needs CRON_SECRET)
//   POST /api/plan?action=seller-earnings  a public seller's markup per order (no customer details)
//   POST /api/plan?action=comp        the Owner gives or ends a plan by hand (Plan Members)
//   POST /api/plan?action=set-plan    the Owner / a Manager sets Basic / Pro / Premium by hand with the amount received
//   POST /api/plan?action=warn        the Owner warns a seller about a shop (note saved on the shop + emailed)
//   POST /api/plan?action=billing     my own plan payments (Subscription > Billing history)
//   GET  /api/plan?action=sitemap     /sitemap.xml for Google (home, products, live shop links)
//   GET  /api/plan?action=page        /?product=ID and /?c=… with that page's own title, photo, price for Google
//   POST /api/plan?action=remove-shop the Owner removes (30 days in Removed shops), restores or deletes a shop
//   GET  /api/plan?action=catalog     public: every approved product, CDN-cached 15 min (saves Firestore reads)
//   POST /api/plan?action=chat        public: the website help chat (order status with phone check, AI shopping answers)
//   POST /api/plan?action=media-upload team: upload token for a product's extra photo / video (Vercel Blob, media kit)
//   POST /api/plan?action=media-delete team: delete one media kit file
//   POST /api/plan?action=lead        public: save an incomplete order (phone + picked products) for the team (CRM)
//   POST /api/plan?action=my-order    signed in: put an order placed without sign-in on my account (code + phone)
//   POST /api/plan?action=courier-check team: courier delivery / return history of a phone number (CRM, FraudBD)
//   POST /api/plan?action=bkash-sms   the Owner's phone forwards bKash "You have received" SMS (key in BKASH_SMS_KEY)
//   POST /api/plan?action=bkash-check public: is this Send Money TrxID received, unused and enough? (checkout)
//   POST /api/plan?action=ai-photo    team: a front / side product photo made by Gemini (Admin product form, home page photo)
//   POST /api/plan?action=supplier    the Owner reads dropshipping.com.bd's product list (Admin > Supplier Import)
//   POST /api/plan?action=supplier-order  Owner / Manager: send an order to dropshipping.com.bd, read its tracking
import init from './_plan/init.js';
import callback from './_plan/callback.js';
import sync from './_plan/sync.js';
import reminders from './_plan/reminders.js';
import sellerEarnings from './_plan/seller.js';
import comp from './_plan/comp.js';
import setPlan from './_plan/setplan.js';
import warn from './_plan/warn.js';
import billing from './_plan/billing.js';
import sitemap from './_plan/sitemap.js';
import page from './_plan/page.js';
import removeShop from './_plan/removeshop.js';
import aiPhoto from './_plan/aiphoto.js';
import stock from './_plan/stock.js';
import supplier from './_plan/supplierapi.js';
import supplierOrder from './_plan/supplierorder.js';
import chat from './_plan/chat.js';
import catalog from './_plan/catalog.js';
import { mediaUpload, mediaDelete } from './_plan/media.js';
import courierCheck from './_plan/courier.js';
import lead from './_plan/lead.js';
import myOrder from './_plan/myorder.js';
import { bkashSms, bkashCheck } from './_plan/bkashsms.js';

// 300 s: a Premium (high quality) Shop the Look picture can take 1-3 minutes (Vercel fluid compute allows up to 300 s)
export const config = { maxDuration: 300 };

const ACTIONS = { init, callback, sync, reminders, 'seller-earnings': sellerEarnings, comp, 'set-plan': setPlan, warn, billing, sitemap, page, 'remove-shop': removeShop, 'ai-photo': aiPhoto, stock, supplier, 'supplier-order': supplierOrder, chat, catalog, 'media-upload': mediaUpload, 'media-delete': mediaDelete, 'courier-check': courierCheck, lead, 'my-order': myOrder, 'bkash-sms': bkashSms, 'bkash-check': bkashCheck };

export default async function handler(req, res) {
  const action = String((req.query && req.query.action) || '');
  const run = ACTIONS[action];
  if (!run) return res.status(404).json({ error: 'Unknown action.' });
  return run(req, res);
}
