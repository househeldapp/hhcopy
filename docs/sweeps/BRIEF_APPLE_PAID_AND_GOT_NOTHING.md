# Brief — a customer can pay Apple and receive nothing

**For:** Richard
**Date:** 26 September 2026
**Tracking:** issue #773
**Status:** defect confirmed in production code. **Not yet reachable by paying
customers** — see Exposure. Must be fixed before the iOS app goes live.

---

## What happens

A parent subscribes to HouseHeld through Apple. Apple charges them. HouseHeld
tells them the payment is being confirmed — and their account is never unlocked.
Tapping Refresh does nothing, no matter how many times they try, and there is no
message explaining why or what to do.

The money has left their account. They have nothing.

## Who it affects

Parents whose Apple ID is already connected to a **different** HouseHeld account.

That sounds like an edge case. It isn't the one you'd guess. The overwhelmingly
common cause is a parent who forgot their password and simply made a second
account — same person, same phone, same Apple ID, new email address. Our own
code comments flag this as the majority case.

It is not subscription sharing or abuse. It is ordinary customers doing an
ordinary thing.

## Why it can't fix itself

This is the part that makes it serious rather than merely annoying.

When a purchase completes, our app asks our server to confirm it, and then tells
Apple **"delivered — you can stop telling us about this."** That instruction is
permanent. Apple will not raise the transaction again.

Our server is wrongly answering "confirmed" when it has actually attached the
subscription to the *other* account. So the app marks the purchase delivered on
the strength of a success that didn't happen, and Apple closes the book on it.

After that:

- The customer cannot fix it. Reinstalling won't. "Restore Purchases" won't.
- Our support team cannot fix it from the app. It needs someone to correct the
  record by hand.
- We have no alert telling us it occurred. The failure is silent on our side —
  it looks like a success in our logs.

## Exposure — the good news, stated precisely

**No paying customer has been harmed by this.** The Apple in-app purchase route
has never passed App Review, so the only people who can currently reach it are
our own testers. Today's exposure is our sandbox accounts, and we found it there.

That is luck rather than design, and it has a hard deadline attached: **the day
Apple approves the app is the day this becomes live for real customers.** It has
to be fixed before then, not after.

I want to be straight about one thing: this is a real, confirmed defect in code
that is deployed to production right now. What is not yet true is that customers
are hitting it. Both halves matter.

## How we found it

Not from a customer report — there couldn't be one. We added instrumentation
this week to answer a different question about the Apple purchase flow, and it
returned four consecutive records showing our server reporting success while the
account in question stayed locked. That contradiction is what exposed it.

The instrument paid for itself on its first day.

## What we're doing

1. **Fix the server** so it correctly refuses when a subscription belongs to
   another account, and returns the explanation we already wrote for exactly
   this situation — *"this subscription is active on another HouseHeld account;
   sign in to that account and you will not be charged twice."* That message has
   existed for some time and has never once been shown to anyone, because the
   refusal that triggers it never fires.
2. **Fix the app** so it never reports a purchase as delivered to Apple unless
   the customer's account was actually unlocked. This is the half that protects
   us against any future server fault, not just this one.
3. **Check for anyone already affected** and correct their record by hand.

Both fixes are small and well understood. The sequencing matters — the server
fix turns a silent failure into a clear, actionable message the app already
knows how to display.

## What I need from you

Nothing urgent tonight. Two things to be aware of:

- This becomes a **release blocker** for the iOS launch. It should not ship
  behind an approval.
- If you hear from anyone testing on TestFlight that a subscription "won't
  activate", that is this, and it needs manual correction rather than
  troubleshooting.

## The one-line version

If a parent's Apple ID is already linked to another HouseHeld account, they can
be charged and get nothing, permanently — and we would never know. Not yet
reachable by real customers, and it must not still be true when Apple approves
the app.
