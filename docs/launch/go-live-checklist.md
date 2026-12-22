# Nutri Foodzee: what we need from you to go live

The website is built and tested. These are the last things only you can give us.
Send each item to the developer privately (never by email in plain text for passwords and keys).

## 1. Accounts to open and keys to send

**Payments (customers pay online)**
- Razorpay account, fully approved (KYC done).
- From Razorpay send: Key ID, Key Secret, Webhook secret.
- Ask Razorpay to switch on **UPI AutoPay** if you want subscriptions to renew automatically.
- Cashfree is also ready if you prefer it or want a second option.
- PhonePe or GoKwik: tell us if you still want one of these; it is not connected yet.

**WhatsApp (order updates, COD "YES" confirmation, chat)**
- Meta WhatsApp Business account with your business number.
- Send: access token, phone number ID, app secret.
- Message templates must be approved by Meta (we have the wording ready).

**SMS (login codes, order SMS)**
- MSG91 account with DLT registration (sender ID like MILLET).
- Send: auth key, sender ID, template IDs for login code, COD code and order updates.

**Email (order emails, invoices)**
- Resend account with your domain verified.
- Send: API key and the "from" address, e.g. orders@yourdomain.

**Courier**
- Shiprocket: a separate API user (Settings → API), the pickup address nickname.
- ST Courier works now by typing the consignment number; nothing needed.

**GST portal name check (business sign-up)**
- Masters India account: username, password, client ID, client secret.
- Optional later: e-way bill from admin needs a GSP account (ClearTax, Masters India or IRIS).

**Marketing (optional)**
- Google Analytics ID and Meta Pixel ID (enter in Admin → Store content).
- Meta Conversions API token.

## 2. Hosting (the developer sets these up with you)

- A server or hosting plan and your website's domain name.
- A PostgreSQL database (most hosts offer one).
- Photo storage: S3, Cloudflare R2 or DigitalOcean Spaces bucket.
- The developer creates the secret values (login secret, scheduled-job secret, push keys, 2-step login key). You don't need to do anything for these.
- Daily database backups are set up on the server.
- To install updates yourself from the admin (Store → Software updates), the store must run on a **Linux VPS** (for example DigitalOcean, Hostinger VPS or AWS), not Vercel, Render or Railway.

## 3. Content only you have

- **Product photos**: real photos of every pack (front, back, label).
- **Nutrition values**: per 100 g from each pack label (13 products still show "see pack label").
- **Grievance officer**: name, phone and email (Admin → Store info). This is required by law.
- **Lawyer review**: terms, privacy policy, returns policy.
- **Accountant review**: HSN codes and GST rates for each product.
- **Translations**: a native speaker checks Tamil, Hindi, Telugu, Malayalam and Kannada.
- **Warehouse address**: the real dispatch address (used on e-way bills and courier pickups).

## 4. Switches to turn on when you are ready (Admin → Settings)

- **Cash on delivery**: today it is OFF (COD limit ₹0). Set the limit, e.g. ₹3,000, to turn it on.
- **Build-a-box offer**: switched off today; turn on in Admin when you want it.
- **Guest checkout**: off as you asked; can be turned on any time.

## 5. Before launch day

- Create real staff accounts, then switch off the sample admin login.
- Do one real ₹1 test order with live payment, WhatsApp and courier.
- Check the site on your own phone.
