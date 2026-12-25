# MASTER DEVELOPMENT PROMPT — REPAIRNEARME

## Build a Complete Location-Based Repair Marketplace

Act as a senior full-stack software architect, UI/UX designer, marketplace developer, payment integration specialist and product engineer.

I want you to design and build a complete, professional, production-ready web application called **RepairNearMe**.

This must NOT be a simple website or static design.

It must be a fully functional, multi-vendor, location-based repair marketplace inspired by the customer experience of Wolt, Just Eat and Uber, designed for every kind of repair. It started with mobile phones, tablets and electronics; since 2026-12-25 (owner's decision) it covers 20 main categories across Denmark. See "All repair categories" below.

The platform connects customers with independent repair shops, repair technicians, courier services and business customers.

The platform owner controls the marketplace, customer bookings, provider onboarding, job distribution, commissions, discounts and payment arrangements.

The website must be modern, mobile-first, scalable, secure and ready for future expansion across Denmark and Europe.

---

# 1. BUSINESS CONCEPT

Brand: RepairNearMe

Tagline: Find it. Fix it. Get it back.

Initial launch market: Copenhagen, Denmark. The marketplace is open to customers and professionals in all of Denmark.

### All repair categories (owner, 2026-12-25)

- The categories live in the database (`main_categories`, `service_categories`) and are edited in Admin > Catalogue. Where the rest of this spec says phone or device, the same flow covers every trade, unless it is about models, IMEI or fixed model prices.
- Electronics keep instant booking and fixed prices. All other trades work through repair requests: the customer posts for free, matching professionals send offers, and the picked offer becomes a booking.
- Professionals see only requests in their trades and area. Regulated work (electrical, plumbing, sewer, cooling) needs an authorisation number that an admin has checked.
- Posting, signing up and sending offers are free. The commission on completed repairs is set in Admin > Commissions (10% at launch). No subscriptions, credits or paywalls.

Future market: All Denmark and eventually other European countries.

Business model: Multi-vendor repair marketplace.

The platform owner earns revenue through:
- Commission on completed repair jobs.
- Partner subscriptions.
- Delivery and collection fees where applicable.
- Business repair agreements.
- Optional promoted partner listings.

The platform should allow independent repair shops and mobile technicians to register and receive customer jobs through RepairNearMe.

Example:

A customer needs an iPhone screen replacement.

They enter their postcode or share their location.

The platform finds providers serving their location.

The customer compares:
- Distance.
- Repair price.
- Customer rating.
- Availability.
- Repair turnaround estimate.
- Home repair availability.
- Pickup and delivery availability.
- Shop drop-off options.

The customer selects a provider, chooses a repair option, books and pays through the platform.

The selected provider receives the job.

The customer can track the entire repair process.

The platform receives its commission and settles the partner's agreed earnings through the marketplace payment system.

---

# 2. REQUIRED USER TYPES

Build separate dashboards with role-based access.

## A. CUSTOMER

Customers must be able to:

1. Register using email, phone or supported social authentication.
2. Log in and reset their password.
3. Save multiple addresses.
4. Use location permission to find nearby repair providers.
5. Search using postcode, address or map location.
6. Browse repair services.
7. Select device brand, model and repair problem.
8. Compare nearby providers.
9. View repair prices or request quotations.
10. Select collection, delivery or shop drop-off.
11. Select a preferred appointment time.
12. Pay securely online.
13. Receive a booking confirmation.
14. Track their repair.
15. Communicate with the assigned provider through a secure booking conversation.
16. Receive notifications.
17. Approve or reject a revised repair quotation.
18. Cancel bookings according to platform policy.
19. Request help or report an issue.
20. Download receipts and invoices.
21. Rate and review completed jobs.
22. View previous bookings.
23. Rebook previous repairs.
24. Manage personal information and privacy settings.

Customer dashboard navigation:

- Overview
- Find a Repair
- My Bookings
- Live Tracking
- Messages
- Addresses
- Payments
- Invoices
- Reviews
- Support
- Account Settings

## B. PARTNER SHOP DASHBOARD

Build a separate portal for every registered repair business.

Do not hardcode only Partner A and Partner B.

The system must support unlimited partner accounts.

Each partner must only see their own customers, jobs, payments, employees and business information.

Partner features:

### Partner registration

- Business name.
- Company registration number (CVR for Denmark).
- Business address.
- Contact person.
- Email.
- Phone number.
- Website.
- Logo.
- Business description.
- Service categories.
- Supported phone brands.
- Supported device models.
- Repair services.
- Service prices.
- Working hours.
- Service radius.
- Pickup availability.
- Home visit availability.
- Shop drop-off availability.
- Bank/payment onboarding information through the payment provider.

Require administrator approval before a new partner becomes publicly bookable.

### Partner dashboard

Navigation:

- Dashboard
- New Job Requests
- Accepted Jobs
- Active Repairs
- Pickup Requests
- Delivery Requests
- Completed Jobs
- Calendar
- Customers
- Services and Prices
- Service Areas
- Employees
- Messages
- Reviews
- Earnings
- Commission Statements
- Payouts
- Business Settings

### Partner job workflow

Every partner must be able to:

1. Receive new job notifications.
2. Accept or reject a job.
3. Propose another appointment time.
4. Confirm collection or drop-off.
5. Mark the phone as received.
6. Upload photographs of the device condition.
7. Inspect the device.
8. Submit an updated repair quotation.
9. Wait for customer approval.
10. Mark repair as approved.
11. Start the repair.
12. Update repair progress.
13. Mark repair completed.
14. Upload repair completion photographs if appropriate.
15. Request collection or delivery.
16. Mark the device ready for collection.
17. Close the job after successful handover.

Partners must never be able to modify platform commission settings, access another partner's jobs or see another provider's financial information.

## C. ADMINISTRATOR — PLATFORM OWNER

This is the most important dashboard.

I need complete administrative control.

Create a secure super-admin dashboard.

Admin navigation:

- Dashboard
- Live Marketplace
- Customers
- Partner Shops
- Technicians
- Business Accounts
- All Repair Jobs
- Job Allocation
- Pickup and Delivery
- Live Map
- Payments
- Commissions
- Partner Payouts
- Discounts and Coupons
- Reviews
- Customer Support
- Disputes and Refunds
- Reports and Analytics
- Notifications
- Website Content
- Categories
- Pricing Rules
- Service Areas
- Settings
- Audit Logs

### Admin capabilities

I must be able to:

- Approve or reject partner applications.
- Suspend or reactivate partner accounts.
- Verify business details.
- Create and edit repair categories.
- Set global platform commission.
- Set individual partner commission rates.
- Set special commission rates for selected services.
- Create promotional discounts.
- Set minimum booking values.
- Manage customer bookings.
- Manually assign a job to Partner A, Partner B or another provider.
- Reassign rejected or unaccepted jobs.
- View all active repairs.
- View live courier or technician locations when location sharing is active.
- Manage customer complaints.
- Manage refunds according to the payment provider's supported workflow.
- Approve partner payouts where applicable.
- View transaction records.
- View partner performance.
- View booking conversion rates.
- View total marketplace revenue.
- Export reports.
- Manage website pages.
- Manage Danish and English translations.

### Job allocation

Build two modes:

1. Automatic allocation.
2. Manual allocation by admin.

Automatic allocation should consider:

- Customer location.
- Partner service radius.
- Repair type.
- Supported device.
- Partner availability.
- Partner acceptance rate.
- Estimated completion time.
- Customer rating.
- Repair price.
- Whether pickup, delivery or home visits are supported.

Allow customers to select their own provider where comparison is enabled.

Allow admin to override automatic allocation.

Do not silently reassign an already accepted job.

---

# 3. CUSTOMER LOCATION AND MAP SEARCH

This is a core feature.

The homepage should have a prominent location search.

Example:

"Find a phone repair near you"

Customers can:

- Enter their address.
- Enter their postcode.
- Use their current location with permission.
- Move a pin on an interactive map.
- Choose a search radius.

Show relevant providers on the map and in a list.

Each provider result should show:

- Shop name.
- Logo or image.
- Distance.
- Customer rating.
- Number of reviews.
- Supported brands.
- Available services.
- Starting price where available.
- Next available appointment.
- Estimated repair duration where confirmed.
- Delivery options.
- Pickup options.
- Home visit availability.

Filters:

- Nearest.
- Lowest price.
- Highest rating.
- Available today.
- Open now.
- Home visit.
- Pickup and delivery.
- Shop drop-off.
- Supported brand.
- Repair category.

Use a map provider such as Google Maps or Mapbox.

The map must not expose a partner's private address or a technician's live location unless the relevant information is authorized for display.

---

# 4. FOUR CUSTOMER SERVICE OPTIONS

Every booking must support these service types.

## OPTION 1 — SHOP DROP-OFF

Customer chooses a repair provider.

Customer visits the repair shop.

The provider repairs the device.

Customer collects the repaired device.

## OPTION 2 — MOBILE TECHNICIAN

Customer chooses a home or workplace visit.

Customer selects a preferred appointment slot.

A qualified technician accepts the job.

The customer can see the technician's arrival status.

If live GPS tracking is enabled, show the technician's approximate live position only during the active assignment.

## OPTION 3 — PICKUP AND RETURN DELIVERY

Customer books a collection time.

A driver collects the phone.

The device is delivered to the assigned repair shop.

The partner inspects and repairs it.

The customer approves any revised quotation.

After repair, a driver returns the device to the customer.

Show collection and return tracking.

## OPTION 4 — SEND BY PARCEL

Customer selects a repair provider.

The platform creates a send-in repair request.

Customer receives packaging and shipping instructions.

Where a shipping integration is configured, generate a shipping label.

Track the parcel to the repair shop.

The shop repairs the device.

Arrange tracked return delivery.

Do not claim a parcel label has been generated unless the shipping provider confirms it.

---

# 5. COMPLETE CUSTOMER REPAIR TRACKER

Build a professional customer tracking page.

Every job must have a unique booking reference.

Example: RNM-2026-000123.

Customer should see:

BOOKING CONFIRMED
↓
PROVIDER ACCEPTED
↓
PICKUP SCHEDULED
↓
DRIVER ON THE WAY
↓
DEVICE COLLECTED
↓
ARRIVED AT REPAIR SHOP
↓
DEVICE INSPECTED
↓
QUOTATION SENT
↓
CUSTOMER APPROVAL REQUIRED
↓
REPAIR APPROVED
↓
REPAIR IN PROGRESS
↓
QUALITY CHECK
↓
REPAIR COMPLETED
↓
READY FOR DELIVERY
↓
DRIVER ON THE WAY
↓
DELIVERED TO CUSTOMER
↓
JOB COMPLETED

The tracking timeline must change automatically when a provider, administrator or courier updates the relevant status.

Do not require every job to use every step.

For example, shop drop-off jobs should not show a driver pickup step.

Customers should see:

- Booking number.
- Provider details.
- Device information.
- Repair description.
- Current status.
- Status update time.
- Expected next step.
- Appointment information.
- Pickup address.
- Delivery address.
- Repair quotation.
- Payment status.
- Provider messages.
- Tracking map when available.

Use real-time updates with Supabase Realtime or another appropriate solution.

A customer must not be shown a fake moving vehicle or invented GPS location.

If live GPS is unavailable, show the last confirmed status and timestamp.

---

# 6. PARTNER A AND PARTNER B TRACKING

Both partners must have separate accounts and separate dashboards.

Example:

Partner A: itsmartsolutions.

Partner B: Another Copenhagen phone repair shop.

Both should receive job requests independently.

Partner A must never see Partner B's private customer records.

Partner B must never see Partner A's private financial information.

Each partner must see:

- Job reference.
- Customer contact details necessary to complete the job.
- Device information.
- Repair request.
- Customer-approved price.
- Pickup or drop-off instructions.
- Appointment time.
- Repair deadline where agreed.
- Job status.
- Customer messages.
- Their own commission and payout information.

Partners should receive notifications for:

- New job.
- Job accepted.
- Job rejected.
- Booking changed.
- Customer quotation approval.
- Payment confirmation.
- Pickup completed.
- Repair completed.
- Delivery completed.
- Customer complaint.

Partner job updates must immediately update the customer's tracker.

---

# 7. LIVE DRIVER AND TECHNICIAN TRACKING

Build a dedicated tracking module.

Support:

- Assigned driver.
- Assigned technician.
- Pickup address.
- Delivery address.
- Scheduled collection time.
- Estimated arrival when supported by routing data.
- Driver or technician status.
- Last known GPS location.
- Map display.
- Customer notifications.

Driver workflow:

1. Job assigned.
2. Driver accepts.
3. Driver starts route.
4. Driver approaching customer.
5. Device collected.
6. Device delivered to repair shop.
7. Return delivery assigned.
8. Driver starts return route.
9. Device delivered.
10. Customer confirms handover.

GPS must be permission-based and only collected while the assigned job is active.

Do not continuously track drivers outside their active work assignments.

Allow drivers to pause location sharing.

Build a driver dashboard that works on mobile phones.

---

# 8. PAYMENT AND COMMISSION SYSTEM

All marketplace payments should be processed through the RepairNearMe platform using an appropriate marketplace payment provider.

Investigate Stripe Connect for Denmark.

The architecture must support:

- Customer payment.
- Partner onboarding.
- Identity and business verification where required.
- Platform commission.
- Partner payout.
- Refunds.
- Partial refunds.
- Disputes.
- Payment status.
- Transaction history.
- Receipts.
- Business invoices.

Example transaction:

Customer pays: 1,000 DKK.

Partner repair earnings: 800 DKK.

Platform commission: 150 DKK.

Customer promotional discount funded by platform: 50 DKK.

These figures are examples only.

Build configurable commission calculations.

Allow:

- Percentage commission.
- Fixed commission.
- Different commission by partner.
- Different commission by service.
- Promotional commission.
- Partner subscription plans.

Important payment rules:

- Never store card details directly.
- Use the payment provider's secure checkout or payment components.
- Use verified payment webhooks.
- Never mark an unpaid job as paid.
- Never pay a partner based on a client-side status change.
- Define refund and payout rules.
- Keep an auditable financial ledger.
- Do not assume all payment providers support the same split-payment, delayed payout or escrow functionality.

Payment and settlement arrangements must be compatible with Danish and EU regulations.

---

# 9. BUSINESS CUSTOMER PORTAL

Create a separate area for companies.

Businesses can:

- Register company information.
- Enter their CVR number.
- Add employees.
- Register company devices.
- Submit repair requests.
- Request multiple phone repairs.
- Book office pickup.
- Request a repair quotation.
- Approve business quotations.
- Track all company devices.
- Receive consolidated invoices where supported.
- Download repair reports.
- Manage employees and permissions.

Create business account roles:

- Business owner.
- Company administrator.
- Employee.

A company must only see its own devices, employees, invoices and repair jobs.

---

# 10. WEBSITE DESIGN AND BRANDING

Create a premium, modern marketplace design.

Brand: RepairNearMe.

Tagline: Find it. Fix it. Get it back.

Visual direction:

- Clean white background.
- Deep navy typography.
- Electric blue primary actions.
- Soft grey cards.
- Modern icons.
- Rounded cards.
- Excellent typography.
- Professional maps.
- Clear pricing.
- Strong visual hierarchy.

Do not make the website look like an ordinary repair shop template.

It should feel like a modern technology marketplace.

The homepage should include:

1. Hero section with location search.
2. Find repair near me.
3. Four service options.
4. Popular phone brands.
5. Featured local repair providers.
6. How it works.
7. Home pickup and delivery.
8. Business repair services.
9. Customer reviews.
10. Become a repair partner.
11. Footer with contact and legal links.

Main navigation:

- Home
- Find a Repair
- How It Works
- Business Repairs
- Become a Partner
- Track My Repair
- Login

Include a language switcher:

- Danish.
- English.

Danish should be the primary launch language in Denmark.

All text must be translation-ready, not hardcoded into components.

---

# 11. REPAIR CATEGORIES

Support an expandable catalogue.

Phone brands:

- Apple / iPhone.
- Samsung.
- Huawei.
- Xiaomi.
- Oppo.
- OnePlus.
- Google Pixel.
- Motorola.
- Nokia.
- Other brands.

Device categories:

- Smartphones.
- Tablets.
- iPads.
- Smartwatches.
- Laptops.
- Other electronics.

Repair categories:

- Screen replacement.
- Battery replacement.
- Charging port.
- Camera.
- Speaker.
- Microphone.
- Back glass.
- Water damage inspection.
- Software troubleshooting.
- Data recovery enquiries.
- Other hardware repairs.

Partners can activate only the services they actually provide.

Do not advertise unverified services.

---

# 12. NOTIFICATIONS AND MESSAGING

Create a notification system.

Support:

- In-app notifications.
- Email notifications.
- SMS notifications through a configurable provider.
- Optional push notifications in a future PWA/mobile application.

Customer notification examples:

- Your booking has been received.
- Your provider has accepted your booking.
- Your pickup is scheduled.
- Your driver is approaching.
- Your phone has arrived at the repair shop.
- Your repair quotation is ready.
- Please approve the repair quotation.
- Your repair is in progress.
- Your phone is ready.
- Your delivery is on its way.
- Your repair is completed.

Partner notifications:

- New repair request.
- Customer accepted quotation.
- Customer cancelled booking.
- Pickup assigned.
- Payment status changed.
- New message.
- New review.

Use configurable notification templates in Danish and English.

---

# 13. DATABASE AND TECHNICAL ARCHITECTURE

First inspect the available project files and development environment.

If there is no existing application, use a modern, maintainable stack such as:

Frontend:
- Next.js.
- React.
- TypeScript.
- Tailwind CSS.
- Accessible component library.

Backend:
- Supabase.
- PostgreSQL.
- Supabase Authentication.
- Supabase Realtime.
- Supabase Storage.
- Server-side API routes or server actions.

Payments:
- Stripe Connect, subject to Danish marketplace eligibility and configuration.

Maps:
- Google Maps or Mapbox.

Notifications:
- Email provider.
- SMS provider.
- Web push where configured.

Deployment:
- Vercel or another suitable production hosting provider.

Use environment variables for all secrets.

Never expose API keys, payment secrets or database service-role keys to the browser.

Create a normalized relational database.

Required tables should include:

- users
- profiles
- roles
- customers
- partners
- partner_employees
- partner_services
- service_categories
- devices
- device_models
- repair_jobs
- repair_job_status_history
- job_assignments
- quotations
- quotation_items
- addresses
- service_areas
- availability_slots
- bookings
- pickup_requests
- delivery_requests
- drivers
- driver_assignments
- tracking_locations
- messages
- notifications
- payments
- refunds
- commission_rules
- commission_transactions
- partner_payouts
- subscriptions
- coupons
- reviews
- business_accounts
- business_employees
- company_devices
- invoices
- support_tickets
- audit_logs

Create proper indexes and foreign keys.

Use Row Level Security.

Implement server-side authorization.

A partner must only access records associated with their partner account.

A customer must only access their own records.

A company must only access its own organization records.

Only authorized administrators can access platform-wide records.

---

# 14. SECURITY, PRIVACY AND LEGAL REQUIREMENTS

This platform will operate in Denmark and must be designed with GDPR and EU consumer protection requirements in mind.

Include:

- Privacy policy.
- Cookie policy.
- Cookie consent management.
- Terms and conditions.
- Partner service agreement.
- Cancellation and refund policy.
- Repair warranty information.
- Clear marketplace role disclosure.
- Customer consent records.
- Data export and deletion request workflows.
- Secure authentication.
- Rate limiting.
- Server-side input validation.
- Audit logging.
- Secure file uploads.
- Role-based permissions.

Do not collect unnecessary personal data.

Never ask customers to submit their device passwords through booking forms.

Device condition photos must be accessible only to authorized users involved in the repair.

Location sharing must be transparent and permission-based.

Payment, VAT, invoicing, refunds and marketplace liability must be reviewed with Danish legal and accounting professionals before launch.

---

# 15. TRACKING STATUS ENGINE

Build a centralized status engine.

Possible statuses:

- pending
- awaiting_provider
- accepted
- rejected
- pickup_scheduled
- driver_assigned
- driver_en_route
- collected
- arrived_at_shop
- inspection
- quotation_pending
- customer_approval_required
- approved
- repair_in_progress
- quality_check
- repair_completed
- ready_for_pickup
- ready_for_delivery
- delivery_assigned
- out_for_delivery
- delivered
- completed
- cancelled
- refund_pending
- refunded
- disputed

Create valid status transitions.

Every status change must:

1. Verify the user's permissions.
2. Verify the current job status.
3. Save a status history record.
4. Save the actor and timestamp.
5. Trigger relevant notifications.
6. Update the customer tracker.
7. Update the partner dashboard.
8. Update the admin dashboard.

Do not allow arbitrary status changes.

---

# 16. ADMIN ANALYTICS

Create a real admin analytics dashboard.

Display:

- Total customers.
- Total approved partners.
- Active partners.
- Total repair bookings.
- Completed jobs.
- Cancelled jobs.
- Jobs awaiting providers.
- Average repair value.
- Gross marketplace transaction value.
- Platform commission revenue.
- Partner payout totals.
- Refund totals.
- Average job completion time.
- Most popular repair brands.
- Most popular repair types.
- Top-performing partners.
- Bookings by postcode.
- Pickup and delivery volume.
- Customer satisfaction.

Use real database data.

If the database has no records, display clearly marked sample/demo data, not invented live business statistics.

---

# 17. IMPORTANT USER EXPERIENCE REQUIREMENTS

The application must be:

- Mobile-first.
- Responsive.
- Fast.
- Accessible.
- SEO-friendly.
- Easy to navigate.
- Easy to use for non-technical customers.

Build a Progressive Web App-friendly experience where practical.

Customers must be able to track a repair without having to understand technical repair terminology.

Use clear status labels.

Show local currency in DKK.

Use Danish date and number formatting when Danish is selected.

Show appointment times in the correct local timezone: Europe/Copenhagen.

---

# 18. REQUIRED DEMONSTRATION SCENARIO

Create a working end-to-end demonstration using fictional sample providers.

Example:

Partner A: itsmartsolutions — Copenhagen.

Partner B: Copenhagen Phone Repair — fictional demonstration business.

Customer: Test Customer.

Repair: iPhone 14 screen replacement.

Customer address: fictional Copenhagen test address.

Demonstrate this workflow:

1. Customer searches for phone repair near postcode 2200.
2. Platform displays Partner A and Partner B.
3. Customer compares both providers.
4. Customer selects Partner B.
5. Customer chooses pickup and return.
6. Customer selects a pickup slot.
7. Customer completes test checkout using a payment sandbox.
8. Partner B receives the job.
9. Partner B accepts the job.
10. Admin sees the booking.
11. Driver is assigned.
12. Customer sees the pickup status.
13. Partner B confirms receipt of the phone.
14. Partner B inspects the phone.
15. Partner B sends a revised quotation.
16. Customer approves the quotation.
17. Partner B starts the repair.
18. Partner B completes quality control.
19. Driver receives a return delivery assignment.
20. Customer sees the delivery status.
21. Driver confirms delivery.
22. Job is completed.
23. Commission is calculated.
24. Partner earnings are updated.
25. Admin sees the completed transaction.

The demo must use clearly marked fictional data and payment sandbox mode.

---

# 19. DEVELOPMENT EXECUTION PLAN

Do not just return a design proposal or code snippets.

Actually build the application in the available coding environment.

Work in phases.

Phase 1:
- Project setup.
- Database schema.
- Authentication.
- Role permissions.
- Customer website.
- Location search.

Phase 2:
- Partner registration.
- Partner dashboard.
- Provider listings.
- Repair services.
- Job allocation.

Phase 3:
- Booking system.
- Customer tracker.
- Partner repair tracker.
- Real-time updates.

Phase 4:
- Driver dashboard.
- Pickup and delivery.
- Map tracking.

Phase 5:
- Payment integration.
- Commission system.
- Partner payouts.

Phase 6:
- Business customer portal.
- Admin analytics.
- Notifications.

Phase 7:
- Security testing.
- Permission testing.
- Mobile testing.
- Performance testing.
- Danish and English translation.
- Deployment documentation.

After each phase:

- Explain what has been built.
- List files created or changed.
- Run the available tests.
- Fix errors before continuing.
- Identify any integrations requiring external credentials.
- Do not pretend a feature is connected if it is only a visual demonstration.

If a feature cannot be completed without API credentials, build its integration interface and clearly explain what is needed to activate it.

Do not use fake GPS, fake payments, fake provider acceptance or fake booking confirmations in production mode.

---

# 20. FINAL DELIVERABLES

I expect:

1. Complete working source code.
2. Customer-facing website.
3. Customer account dashboard.
4. Customer live repair tracker.
5. Partner registration system.
6. Separate partner dashboards.
7. Administrator dashboard.
8. Driver and technician dashboard.
9. Location and map search.
10. Booking and appointment system.
11. Payment and commission architecture.
12. Business customer portal.
13. Danish and English languages.
14. Database migrations.
15. Secure authorization and database policies.
16. Environment variable example file.
17. Setup instructions.
18. Deployment instructions.
19. API integration documentation.
20. Testing instructions.
21. Sample demonstration accounts and fictional data.
22. A clear list of unfinished integrations and production launch requirements.

## MOST IMPORTANT INSTRUCTION

Build this as a real marketplace platform, not a brochure website.

Think of RepairNearMe as the Wolt of repair services.

The customer should be able to find a repair provider based on location, compare offers, book, pay and track their device.

The partner should be able to receive jobs, perform repairs, update customers and receive their earnings.

The administrator should control the marketplace and understand every transaction.

Make the platform scalable so that 2 repair partners today can become 200 partners in the future.

Start by inspecting the development environment, presenting a concise architecture and implementation plan, and then begin building the actual application. Do not stop after the architecture proposal.