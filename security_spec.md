# VarsityNest Security Specification

## Core Data Invariants
1. **PII Isolation**: `/users/{userId}` holds email, phone, and Zimbabwe National ID (`XX-XXXXXXX-X-XX`). Only the owner (`uid == userId`) or a verified admin may read it.
2. **No Self-Verification**: Users cannot set `landlordVerified: true` when creating or updating their own `/users/{userId}` profile or `/listings/{listingId}` document.
3. **National ID Booking Gate**: A `/bookings/{bookingId}` document can only be created by an email-verified user whose `/users/{uid}` document exists, has `registered == true`, has a valid Zimbabwe National ID matching `incoming().studentNationalId`, and references an existing approved `/listings/{listingId}` with matching `landlordId`.
4. **4–8 Photo Requirement**: Every `/listings/{listingId}` must contain between 4 and 8 photo paths/URLs (each a valid string under 500 chars).
5. **Same-House Chat Isolation**: `/listings/{listingId}/messages/{messageId}` is readable and writable exclusively by the property's landlord (`listing.ownerId`), an active resident in `/houseMembers/{listingId}_{uid}` (`active == true`), or a verified admin. Only landlords or admins may broadcast `kind == 'announcement'`.
6. **Terminal Booking Locking**: Once a booking reaches `declined` or `cancelled`, non-admins cannot mutate it.
7. **Temporal Integrity & Immutability**: `createdAt == request.time` on create; `updatedAt == request.time` on update; owner/student/landlord/listing IDs and `createdAt` are immutable after create.

## The Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Shadow field on user profile create**: `{ ...validUser, isAdmin: true }`
2. **Self-assigned host verification**: `{ ...validUser, landlordVerified: true }`
3. **Invalid Zimbabwe National ID**: `{ ...validUser, nationalId: "12345" }`
4. **Cross-user PII read**: User B calls `get(/users/userA)`
5. **Unregistered student booking**: Signed-in user without `/users/{uid}` creates `/bookings/b1`
6. **Spoofed studentId on booking**: User A creates `/bookings/b2` with `studentId: "userB"`
7. **Too few photos on listing**: Landlord creates `/listings/l1` with `photos: [url1, url2]` (size 2 < 4)
8. **Too many photos on listing**: Landlord creates `/listings/l2` with 9 photos (size 9 > 8)
9. **Self-approved listing**: Non-admin creates `/listings/l3` with `approvalStatus: "approved"`
10. **Non-resident house chat snooping**: Outsider reads `/listings/l1/messages/m1`
11. **Resident spoofing landlord broadcast**: Active tenant posts `kind: "announcement"` in `/listings/l1/messages/m2`
12. **Terminal state reopen**: Student updates a `declined` booking back to `confirmed`
