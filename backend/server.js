'use strict';

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { randomUUID } = crypto;
const { EventEmitter } = require('node:events');
const zlib = require('node:zlib');

try { require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true }); } catch { }

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const multer = require('multer');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

const gemini = require('./gemini');
const SkillPlaces = require(path.resolve(__dirname, '..', 'places.js'));   // gazetteer + misspelling helpers, shared with the page
const { createModerator, MESSAGES: MODERATION_MESSAGES } = require('./moderation');

/* ============================================================================
 * Guides, sitemap, robots.txt, llms.txt and logo (formerly articles.js, now part of this file).
 * To add an article, add an object to ARTICLES below.
 * ========================================================================= */
const articles = (() => {
  const module = { exports: {} };

  /* ============================================================================
   * SkillLink guides: real, crawlable pages (not part of the single-page app).
   *
   *   /guides            the index
   *   /guides/<slug>     one article
   *   /sitemap.xml, /robots.txt, /llms.txt, /logo.svg   (helpers for search engines and AI readers)
   *
   * To add an article, add an object to ARTICLES below. Nothing else needs to change: the index, the landing-page
   * links, the sitemap, llms.txt and the structured data all read this list.
   *
   * Body blocks: { h: "Heading", p: ["paragraph", ...], ul: ["bullet", ...] } — plain text only, it is escaped.
   * ========================================================================= */

  const SITE_NAME = 'SkillLink';
  const PUBLISHED = '2026-11-14';
  const FONTS_URL = 'https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600&family=Newsreader:opsz,wght@6..72,500&family=Space+Grotesk:wght@500;700&display=swap';

  const ARTICLES = [
    {
      slug: 'how-to-hire-a-local-service-provider-safely',
      title: 'How to hire a local service provider safely',
      description: 'Check ratings and reviews, agree on the price in chat, and plan the first visit. A practical safety checklist for hiring home and local service providers.',
      body: [
        {
          p: [
            'Letting a stranger into your home or handing over your phone, car or laptop takes a little trust. The good news is that most of the risk can be removed before the provider ever arrives. This guide walks through what to check, what to ask and what to do if something goes wrong.'
          ]
        },
        {
          h: 'Start with the listing, not the promise', p: [
            'Anyone can say they are experienced. A listing gives you things you can actually check.'
          ], ul: [
            'Rating and number of reviews. A 5.0 from one review tells you much less than a 4.7 from thirty.',
            'The most recent reviews. Work quality changes over time, so read the newest ones first.',
            'Skills listed on the service. They should match your job, not just your category.',
            'A specific description. “Aircon cleaning and freon refill for split-type units” says more than “quality service”.'
          ]
        },
        {
          h: 'Ask your questions in chat before you hire', p: [
            'Chat lets you ask before you commit, and it keeps a record. Use it to confirm what is included, how long the job should take, who buys materials and what time the provider can arrive.',
            'Keep the conversation in the app. If the price or schedule changes later, you both have the original message to point to.'
          ]
        },
        {
          h: 'Agree on the price and the scope first', p: [
            'Services are priced per hour, per day or per job, and they are not the same thing. Ask for your total in pesos, not just the rate. If the provider finds extra work once they start, ask them to explain it and agree on the cost before they continue.',
            'Do not pay in advance. On SkillLink you pay the provider in cash after the job is done, so you can check the result first.'
          ]
        },
        {
          h: 'Plan the first visit', ul: [
            'Have another person at home for a first job, or tell someone the time and place.',
            'Put valuables and documents away before the provider arrives.',
            'Clear the work area so the job goes faster and nothing gets damaged.',
            'Use the live map once the provider is on the way, so you know when to expect them.'
          ]
        },
        {
          h: 'Red flags worth walking away from', p: [
            'Most providers are honest and want a good review. A few warning signs are still worth taking seriously.'
          ], ul: [
            'They ask for payment in advance, or want to move the conversation and the payment off the app.',
            'They will not put the price in writing or keep changing it when you ask.',
            'They pressure you to decide right now.',
            'The listing is vague, has no reviews and the price is far below everyone else’s.',
            'They avoid answering simple questions about what the job involves.'
          ]
        },
        {
          h: 'If something goes wrong', p: [
            'Start by talking to the provider in chat. Many problems are misunderstandings that can be fixed with a clear message.',
            'If the behavior was unsafe or unfair, use Report in your History after the job. Reports are reviewed, and reviews and chat are filtered for abusive language. When you rate a job, describe what really happened. Honest reviews are what make the next person’s choice easier.'
          ]
        }
      ]
    },
    {
      slug: 'how-to-compare-service-providers',
      title: 'How to compare service providers before you hire',
      description: 'Use filters, read reviews and work out the real cost of per-hour, per-day and per-job prices so you can pick the right local provider with confidence.',
      body: [
        {
          p: [
            'When three providers offer the same service, the cheapest one is not always the best value and the highest rated one is not always available. Comparing them takes a few minutes if you know what to look at.'
          ]
        },
        {
          h: 'Narrow the list first', p: [
            'Browse by category or search for the service, the provider or the category. Then use the filters: set a maximum price, a minimum rating and a pricing type. Doing this first leaves you with a shortlist of two or three instead of dozens.'
          ]
        },
        {
          h: 'Work out the real price', p: [
            'Prices can be per hour, per day or per job, so convert them to a total before you compare. For example, a ₱300 per hour service that needs five hours costs about ₱1,500. A ₱1,200 per job listing is cheaper if the work is the same. A ₱900 per day provider who finishes in half a day may beat both.',
            'These numbers are only an illustration. The point is to ask the provider for an estimate of the total time and any material costs, then compare totals.'
          ]
        },
        {
          h: 'Read ratings the useful way', ul: [
            'Look at how many people rated, not only the average.',
            'Read the lowest reviews. They show what can go wrong and how the provider handled it.',
            'Check whether the provider replies to reviews. A calm, specific reply is a good sign.',
            'Prefer recent reviews. A provider who was great last year may have changed.'
          ]
        },
        {
          h: 'Match the skills to the job', p: [
            'The skills on a service page tell you what the provider actually does. If you need a split-type aircon cleaned, a listing that names it beats a general “technician” listing, even at a slightly higher price.'
          ]
        },
        {
          h: 'Check availability before you fall in love with a profile', p: [
            'Each provider shows when they work. When you send a request for a date outside their schedule, it is flagged for them. They may still accept, but you will get a faster answer by picking a day they list.'
          ]
        },
        {
          h: 'A worked comparison', p: [
            'Imagine three providers for the same bathroom repair. Provider A charges ₱350 per hour and estimates four hours, so ₱1,400 plus parts. Provider B charges ₱1,500 per job and includes the small parts. Provider C charges ₱1,000 per day, and the job fits in a day, but parts are extra.',
            'If the parts cost ₱300, the totals are ₱1,700 for A, ₱1,500 for B and ₱1,300 for C. If the parts cost ₱700, they become ₱2,100, ₱1,500 and ₱1,700. Same three listings, but a different winner depending on the parts.',
            'Again, these figures are made up for illustration. What matters is the habit: always turn each price into a total for your job before you compare.'
          ]
        },
        {
          h: 'Use your location', p: [
            'Distance affects how soon someone can arrive. If you share your location, SkillLink can show services available near you, and you can combine that with the same price and rating filters.'
          ]
        },
        {
          h: 'Chat with your top two', p: [
            'Send both the same short message describing the job. Compare how quickly they reply and how clearly they answer. That tells you a lot about how the job will go.',
            'If nothing fits, use Request Service in the footer and you will be notified when a provider offers it.'
          ]
        }
      ]
    },
    {
      slug: 'how-to-price-your-services',
      title: 'How to price your services as a new provider',
      description: 'Work out your costs, choose between per-hour, per-day and per-job pricing, and set a fair first price for your service on SkillLink.',
      body: [
        {
          p: [
            'Pricing is the hardest part of listing a service for the first time. Set it too low and you work hard for little. Set it too high and nobody sends a request. This guide gives you a simple way to find a fair starting point.'
          ]
        },
        {
          h: 'Know what the job really costs you', p: [
            'Start with your own numbers, not other people’s prices.'
          ], ul: [
            'Your time on the job, plus the time spent traveling and getting there.',
            'Transport costs such as fuel or fare.',
            'Tools and supplies that wear out.',
            'The unpaid time: answering chat, estimating, and returning to fix problems.'
          ]
        },
        {
          h: 'Choose the pricing type that fits the work', ul: [
            'Per hour suits work where the length is hard to predict, such as tutoring or troubleshooting.',
            'Per day suits long on-site work such as painting, event help or a full-day shoot.',
            'Per job suits work with a clear result, such as a logo, a website page or a standard cleaning.'
          ], p: [
            'Customers compare totals, so pick the type that lets them picture the final cost.'
          ]
        },
        {
          h: 'Look at your category, then decide', p: [
            'Browse similar services on SkillLink to see the range for your kind of work. Do not copy the lowest price. A very low price can signal low quality, and it is hard to raise later. Place yourself where your experience and the quality of your work justify it.'
          ]
        },
        {
          h: 'A simple example', p: [
            'Say a cleaning job takes four hours, travel adds one hour, and supplies cost ₱150. If you want to earn ₱200 for each hour of work, that is ₱1,000 for five hours plus ₱150 for supplies, or ₱1,150. You could list it as a per-job price of ₱1,200 and say clearly what is included. The numbers here are only an example. Use your own.'
          ]
        },
        {
          h: 'Say what is included', p: [
            'Most disputes are about scope. State whether materials, travel and a return visit to fix problems are included. A clear listing prevents awkward conversations later.'
          ]
        },
        {
          h: 'Common pricing mistakes', ul: [
            'Pricing only for the hours of work and forgetting travel and supplies.',
            'Copying the cheapest listing in your category.',
            'Leaving the scope open, so every job grows without the price growing.',
            'Never changing the price, even after your skills and reviews have grown.'
          ]
        },
        {
          h: 'Raising your price', p: [
            'Raise it in small steps rather than one big jump, and do it when your rating and your requests are healthy. Update the listing, and tell returning customers before the next job so there are no surprises.'
          ]
        },
        {
          h: 'Use demand and reviews to adjust', p: [
            'Your dashboard shows your rating and which skills people are asking for. When your reviews are strong and requests are coming in steadily, raise your price a little. When requests are slow, check whether the title, description and price match what customers are looking for.'
          ]
        }
      ]
    },
    {
      slug: 'how-to-write-a-service-listing',
      title: 'How to write a service listing that gets booked',
      description: 'Name your service clearly, choose the right skills, set honest availability and say what is included in a listing customers send requests to.',
      body: [
        {
          p: [
            'Customers decide in seconds. They scan the title, the price, the rating and the first line of the description. A clear listing helps the right customers find you and keeps away the wrong ones.'
          ]
        },
        {
          h: 'Name the service the way customers search for it', p: [
            'Use the words a customer would type. “Aircon cleaning and repair” is easy to find. “Quality professional service” is not. If you offer more than one thing, add a separate service for each so each one can be found, priced and reviewed on its own.'
          ]
        },
        {
          h: 'Make the first sentence count', p: [
            'Say what you do, for whom and where. For example: “I clean and repair split-type and window aircon units for homes and small shops in Surigao City.” Details such as brands, sizes or typical jobs help customers trust that you know the work.'
          ]
        },
        {
          h: 'Choose the category and skills carefully', p: [
            'The category puts you in the right browse list, and the skills are what customers and search match against. List the skills you actually have, in plain words, and not more than you can deliver.'
          ]
        },
        {
          h: 'Say what is and is not included', ul: [
            'Whether materials, parts and travel are included in the price.',
            'How long a typical job takes.',
            'Whether you return to fix problems with your own work.',
            'Anything you do not do, so nobody is surprised.'
          ]
        },
        {
          h: 'Keep your availability honest', p: [
            'Set your schedule to the days you really work. Requests for days outside it are flagged for you, but it is better to attract requests you can accept. Update the schedule when your week changes.'
          ]
        },
        {
          h: 'Answer quickly and reply to reviews', p: [
            'A fast, polite reply in chat often decides who gets the job. After the job, reply to reviews. Thank people for good ones, and answer the critical ones calmly and with facts. Future customers read those replies.'
          ]
        },
        {
          h: 'Fill in your profile too', p: [
            'Customers often open the provider’s profile before they send a request. A clear photo, your real name, your location and the skills you offer make you look like someone worth hiring. Keep the profile and the listings telling the same story.'
          ]
        },
        {
          h: 'A weak listing and a strong one', p: [
            'Weak: “Cleaning service. Good work. Message me.” It says nothing about what you clean, where you work or what the price includes.',
            'Strong: “Deep cleaning for apartments and small houses in Surigao City. Bring your own supplies or use mine for an extra fee. A one-bedroom takes about four hours. Available Monday to Saturday.” This tells a customer exactly what they get, how long it takes and when you work.'
          ]
        },
        {
          h: 'A short template', p: [
            'Title: what you do, in customer words. First line: what, for whom, where. Then a short list of what is included, how long it takes and how you work. Finish with the days you are available.'
          ]
        }
      ]
    },
    {
      slug: 'how-booking-works-on-skilllink',
      title: 'How booking works on SkillLink, from request to review',
      description: 'Send a request, wait for the provider to accept, follow them on the live map and rate the job. Every step of hiring on SkillLink explained.',
      body: [
        {
          p: [
            'Hiring on SkillLink does not happen automatically. A customer sends a request and the provider decides whether to take the job. Here is what happens at each step.'
          ]
        },
        {
          h: 'For customers', ul: [
            'Find a service. Browse by category or search, then compare price, rating, skills and availability.',
            'Ask first if you want to. Chat with the provider about the job before you send a request. You need to log in or sign up to chat, hire or send a request.',
            'Send a request. Choose the date, time and place for the job. You can cancel a request that is still waiting for an answer.',
            'Wait for the answer. The provider accepts or declines. Once accepted, the job appears in your list of services you hired.',
            'Follow the provider. When they are on the way, you can see them on a live map.',
            'Pay after the job. You pay the provider in cash after the work is done. GCash, Maya and card options appear at checkout, but online payments are not working currently.',
            'Rate and review. Completed jobs appear in your History, where you can rate the provider, write a review or report a problem.'
          ]
        },
        {
          h: 'What if the provider does not work that day?', p: [
            'Each provider sets a schedule. If you ask for a date they do not work, the request is flagged for them and they may still accept it. Choosing a day on their schedule gets you a quicker answer.'
          ]
        },
        {
          h: 'For providers', ul: [
            'Become a provider from your profile, complete the short form and list each service with its price, pricing type, skills and description.',
            'Requests arrive for you to accept or decline. Check the date and details, and use chat if you need to ask something.',
            'Share your position while you are on the way so the customer knows when to expect you.',
            'After the job, read and reply to reviews. Your dashboard shows your rating and the skills in demand.'
          ]
        },
        {
          h: 'Changing plans', p: [
            'Customers can cancel a request while it is still waiting for an answer. Once a job is accepted, message the provider in chat before the job starts and agree on what to do, whether that is a new time or a cancellation. Doing it early is courteous and gives the provider a chance to offer the slot to someone else.'
          ]
        },
        {
          h: 'Tips for a smooth first booking', ul: [
            'Describe the job clearly when you send the request, and use chat for the details.',
            'Choose a date and time that fits the provider’s schedule.',
            'Providers: answer requests promptly, even if the answer is no. A quick decline helps the customer find someone else.',
            'Keep all agreements about price and scope in chat.'
          ]
        },
        {
          h: 'If something goes wrong', p: [
            'Customers can report a problem after a job, and providers can report inappropriate behavior from a client. Chat and reviews are filtered for abusive language. Our safety guide has more on how to hire with confidence.'
          ]
        }
      ]
    },
    {
      slug: 'home-repair-job-checklist',
      title: 'A simple checklist to follow before any home repair job',
      description: 'Describe the problem, agree on materials and price, and know what to check afterward. A short checklist that helps home repair jobs go smoothly.',
      body: [
        {
          p: [
            'A few minutes of preparation saves hours on the day. Use this checklist before a plumber, electrician, technician or handyman arrives.'
          ]
        },
        {
          h: 'Before you hire', ul: [
            'Describe the problem in a message: what is wrong, since when, and what you already tried.',
            'Attach photos in chat. A clear picture helps the provider bring the right parts and give a better estimate.',
            'Ask what the estimate includes: labor, parts, travel and any return visit.',
            'Confirm who buys the materials and agree on how you will see the receipts.',
            'Agree on the date, the arrival time and roughly how long the job takes.'
          ]
        },
        {
          h: 'Before the provider arrives', ul: [
            'Clear the work area and cover or move furniture.',
            'Find the water shutoff, the circuit breaker and any switches the provider may ask about.',
            'Put away valuables and documents.',
            'Have someone else at home if it is your first time hiring this person.'
          ]
        },
        {
          h: 'During the job', ul: [
            'Ask the provider to explain what they found before doing extra work.',
            'Agree on the cost of any extra work before it starts, and write it in chat.',
            'Do not hover, but stay nearby in case questions come up.'
          ]
        },
        {
          h: 'After the job', ul: [
            'Test the repair while the provider is still there: run the tap, flip the switch, start the unit.',
            'Ask how long the repair should last and what to do if the problem returns.',
            'Pay the agreed amount in cash once you are satisfied.',
            'Rate the job and write a short, honest review. Mention what the provider did well and anything they could improve.'
          ]
        },
        {
          h: 'Know when to call a licensed professional', p: [
            'Some jobs are not worth the risk, even if the price is lower. Anything involving gas, major electrical work such as changing the main panel or rewiring, or structural changes to walls and roofs should be done by someone with the proper training and, where required, a license. Ask for proof of qualifications for these jobs and do not be shy about it.'
          ]
        },
        {
          h: 'Questions worth asking any repair provider', ul: [
            'What do you think is wrong, and how sure are you?',
            'What will you need to replace, and what will it cost?',
            'How long should the repair last?',
            'What happens if the problem returns?'
          ]
        },
        {
          h: 'If the problem comes back', p: [
            'Message the provider in the same chat so the history stays together. Most providers want to fix their own work. If you cannot agree, report the problem from your History so it can be reviewed.'
          ]
        }
      ]
    }
  ];

  /* ------------------------------------------------------------------ helpers */

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const json = obj => JSON.stringify(obj).replace(/</g, '\\u003c');
  const words = a => a.body.reduce((n, b) => n + [].concat(b.p || [], b.ul || []).join(' ').split(/\s+/).filter(Boolean).length, 0);
  const minutes = a => Math.max(2, Math.round(words(a) / 200));
  const dateLabel = iso => new Intl.DateTimeFormat('en-PH', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T00:00:00Z'));
  const list = () => ARTICLES.map(a => ({ slug: a.slug, title: a.title, description: a.description }));
  const get = slug => ARTICLES.find(a => a.slug === slug) || null;

  /** The mark from the page header as a standalone SVG: favicon, structured-data logo and the guide pages' header. */
  const LOGO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -30 173 173" width="173" height="173">'
    + '<defs><clipPath id="c"><path d="M0 0H160V120H0Z M50 64A12 12 0 0 0 50 88H120A12 12 0 0 0 120 64Z M133.18 72.63L134.82 75.37L154.32 63.67L152.68 60.93Z"/></clipPath></defs>'
    + '<rect x="-6" y="-30" width="173" height="173" rx="34" fill="#fff"/>'
    + '<circle cx="44" cy="25" r="17" fill="#0F1D18"/>'
    + '<path d="M68.65 58A22 22 0 0 0 56 54H36A22 22 0 0 0 36 98H56A22 22 0 0 0 68.65 94" fill="none" stroke="#0F1D18" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>'
    + '<g clip-path="url(#c)"><rect x="91" y="50" width="62" height="50" rx="10" fill="#2E6B52"/><path d="M111 50V43a6 6 0 0 1 6-6h10a6 6 0 0 1 6 6V50" fill="none" stroke="#2E6B52" stroke-width="7"/></g>'
    + '<rect x="44" y="70" width="82" height="12" rx="6" fill="#0F1D18"/></svg>';

  const MARK_INLINE = '<svg class="mark" viewBox="6 6 149 101" aria-hidden="true" focusable="false">'
    + '<defs><clipPath id="cut"><path d="M0 0H160V120H0Z M50 64A12 12 0 0 0 50 88H120A12 12 0 0 0 120 64Z M133.18 72.63L134.82 75.37L154.32 63.67L152.68 60.93Z"/></clipPath></defs>'
    + '<circle cx="44" cy="25" r="17" fill="var(--ink)"/>'
    + '<path d="M68.65 58A22 22 0 0 0 56 54H36A22 22 0 0 0 36 98H56A22 22 0 0 0 68.65 94" fill="none" stroke="var(--ink)" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>'
    + '<g clip-path="url(#cut)"><rect x="91" y="50" width="62" height="50" rx="10" fill="var(--fern)"/><path d="M111 50V43a6 6 0 0 1 6-6h10a6 6 0 0 1 6 6V50" fill="none" stroke="var(--fern)" stroke-width="7"/></g>'
    + '<rect x="44" y="70" width="82" height="12" rx="6" fill="var(--ink)"/></svg>';

  const PAGE_CSS = `
:root{--ink:#0F1D18;--fern:#2E6B52;--bg:#fff;--surface:#F6F8F7;--text:#0F1D18;--muted:#4F5F58;--line:#DDE3E0;--accent:#2E6B52;--on-accent:#fff;color-scheme:light}
:root[data-theme="dark"]{--ink:#F4F1EA;--fern:#7FE3B5;--bg:#0F1D18;--surface:#15261F;--text:#F4F1EA;--muted:#A9B8B0;--line:#263A32;--accent:#7FE3B5;--on-accent:#0F1D18;color-scheme:dark}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font:400 1.0625rem/1.45 "Hanken Grotesk",system-ui,sans-serif}
a{color:var(--accent)}
a:focus-visible,button:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.top{display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:.9rem clamp(1rem,4vw,2.5rem);border-bottom:1px solid var(--line)}
.brand{display:inline-flex;align-items:center;gap:.6rem;color:var(--text);text-decoration:none;font:700 1.25rem/1 "Space Grotesk",system-ui,sans-serif}
.brand .mark{width:2.4rem;height:auto}
.brand b{color:var(--accent);font-weight:700}
.top nav{display:flex;align-items:center;gap:1.25rem;font:500 .9375rem "Space Grotesk",system-ui,sans-serif}
.top nav a{color:var(--text);text-decoration:none}
.top nav a:hover{color:var(--accent)}
.btn{display:inline-block;padding:.65rem 1.1rem;border-radius:8px;background:var(--accent);color:var(--on-accent)!important;text-decoration:none;font:600 .9375rem "Space Grotesk",system-ui,sans-serif}
.wrap{width:min(100% - 2rem,44rem);margin:0 auto;padding:2.5rem 0 4rem}
.crumbs{margin:0 0 1.5rem;font-size:.875rem;color:var(--muted)}
.crumbs ol{display:flex;flex-wrap:wrap;gap:.25rem .5rem;margin:0;padding:0;list-style:none}
.crumbs li+li::before{content:"/";margin-right:.5rem;color:var(--line)}
.crumbs a{color:var(--muted)}
h1,h2{font-family:"Newsreader",Georgia,serif;font-weight:500;color:var(--text)}
h1{margin:0 0 .75rem;font-size:clamp(2rem,1.4rem + 2.6vw,3rem);line-height:1.1;letter-spacing:-.01em}
h2{margin:2.5rem 0 .75rem;font-size:clamp(1.4rem,1.2rem + .9vw,1.75rem);line-height:1.2}
p{margin:0 0 1.1rem}
ul{margin:0 0 1.25rem;padding-left:1.25rem}
li{margin-bottom:.5rem}
.meta{margin:0 0 2rem;color:var(--muted);font-size:.9375rem}
.lede{font-size:1.0625rem;color:var(--text)}
article,.cta{font-size:1rem}
article .lede{font-size:inherit}
.cta{margin:3rem 0 0;padding:1.5rem;border:1px solid var(--line);border-radius:12px;background:var(--surface)}
.cta h2{margin-top:0}
.more{margin-top:3rem}
.more h2{margin-top:0}
.cards{display:grid;gap:.75rem;margin:0;padding:0;list-style:none}
.cards a{display:block;padding:1rem 1.1rem;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--text);text-decoration:none}
.cards a:hover{border-color:var(--accent)}
.cards strong{display:block;font:600 1.0625rem/1.3 "Space Grotesk",system-ui,sans-serif}
.cards span{display:block;margin-top:.25rem;color:var(--muted);font-size:.9375rem;line-height:1.5}
.foot{padding:1.5rem clamp(1rem,4vw,2.5rem);border-top:1px solid var(--line);color:var(--muted);font-size:.875rem;display:flex;flex-wrap:wrap;gap:.5rem 1.5rem;justify-content:space-between}
.foot a{color:var(--muted)}
@media (max-width:1023px){.lede{font-size:1rem}}
@media (max-width:599px){body{line-height:1.4}.lede{font-size:1rem}article,.cta{font-size:.9375rem}}
@media (max-width:520px){.top nav a:not(.btn){display:none}}
@media (prefers-reduced-motion:no-preference){html{scroll-behavior:smooth}}
`;

  /** Shared head, header and footer. `@@NONCE@@` is replaced per response by the caller. */
  function shell({ origin, path, title, description, type, body, jsonld, published }) {
    const url = origin + path;
    const image = origin + '/og-image.png';
    return `<!DOCTYPE html>
<html lang="en-PH" data-theme="light">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="index, follow, max-image-preview:large">
<link rel="canonical" href="${esc(url)}">
<link rel="icon" href="/logo.svg" type="image/svg+xml">
<meta name="theme-color" content="#FFFFFF" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0F1D18" media="(prefers-color-scheme: dark)">
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:type" content="${type}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="SkillLink: hire skilled people, offer your own skills">
<meta property="og:locale" content="en_PH">${published ? `
<meta property="article:published_time" content="${published}">
<meta property="article:modified_time" content="${published}">` : ''}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(image)}">
<script nonce="@@NONCE@@">(function(){var t;try{t=localStorage.getItem('sl-theme')}catch(e){}if(!t)t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.theme=t})();</script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS_URL}">
<style>${PAGE_CSS}</style>
<script type="application/ld+json" nonce="@@NONCE@@">${json(jsonld)}</script>
</head>
<body>
<header class="top">
<a class="brand" href="/" aria-label="SkillLink home">${MARK_INLINE}<span>Skill<b>Link</b></span></a>
<nav aria-label="Main"><a href="/guides">Guides</a><a class="btn" href="/">Find a service</a></nav>
</header>
${body}
<footer class="foot">
<span>© 2026 SkillLink. All rights reserved.</span>
<nav aria-label="Footer"><a href="/guides">Guides</a> &nbsp; <a href="/terms">Terms</a> &nbsp; <a href="/privacy">Privacy</a></nav>
</footer>
</body>
</html>`;
  }

  const orgRef = origin => ({ '@id': origin + '/#organization' });
  const orgNode = origin => ({
    '@type': 'Organization', '@id': origin + '/#organization', name: SITE_NAME, url: origin + '/',
    logo: { '@type': 'ImageObject', url: origin + '/logo.svg' }
  });

  function indexPage(origin) {
    const path = '/guides';
    const title = 'Guides for hiring and offering local services | SkillLink';
    const description = 'Practical guides on hiring local service providers safely, comparing prices and reviews, pricing your own services and writing a listing that gets booked.';
    const jsonld = {
      '@context': 'https://schema.org',
      '@graph': [
        orgNode(origin),
        {
          '@type': 'CollectionPage', '@id': origin + path + '#page', url: origin + path, name: title, description,
          isPartOf: { '@id': origin + '/#website' }, publisher: orgRef(origin), inLanguage: 'en-PH',
          mainEntity: { '@id': origin + path + '#list' }
        },
        {
          '@type': 'ItemList', '@id': origin + path + '#list',
          itemListElement: ARTICLES.map((a, i) => ({ '@type': 'ListItem', position: i + 1, url: `${origin}/guides/${a.slug}`, name: a.title }))
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: origin + '/' },
            { '@type': 'ListItem', position: 2, name: 'Guides', item: origin + path }
          ]
        }
      ]
    };
    const body = `<main class="wrap">
<nav class="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li aria-current="page">Guides</li></ol></nav>
<h1>Guides for hiring and offering local services</h1>
<p class="lede">Short, practical articles for people who need a job done and for people who want to get hired.</p>
<ul class="cards">
${ARTICLES.map(a => `<li><a href="/guides/${a.slug}"><strong>${esc(a.title)}</strong><span>${esc(a.description)}</span></a></li>`).join('\n')}
</ul>
</main>`;
    return shell({ origin, path, title, description, type: 'website', body, jsonld });
  }

  function articlePage(a, origin) {
    const path = '/guides/' + a.slug;
    const title = `${a.title} | SkillLink`;
    const others = ARTICLES.filter(x => x.slug !== a.slug).slice(0, 3);
    const jsonld = {
      '@context': 'https://schema.org',
      '@graph': [
        orgNode(origin),
        {
          '@type': 'Article', '@id': origin + path + '#article', headline: a.title, description: a.description,
          datePublished: PUBLISHED, dateModified: PUBLISHED, inLanguage: 'en-PH', wordCount: words(a),
          image: origin + '/og-image.png',
          author: orgRef(origin), publisher: orgRef(origin),
          mainEntityOfPage: { '@type': 'WebPage', '@id': origin + path }, isPartOf: { '@id': origin + '/guides#page' }
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: origin + '/' },
            { '@type': 'ListItem', position: 2, name: 'Guides', item: origin + '/guides' },
            { '@type': 'ListItem', position: 3, name: a.title, item: origin + path }
          ]
        }
      ]
    };
    const [intro, ...sections] = a.body;
    const block = b => (b.h ? `<h2>${esc(b.h)}</h2>\n` : '')
      + (b.p || []).map(t => `<p>${esc(t)}</p>`).join('\n')
      + (b.ul ? `\n<ul>\n${b.ul.map(t => `<li>${esc(t)}</li>`).join('\n')}\n</ul>` : '');
    const body = `<main class="wrap">
<nav class="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/guides">Guides</a></li><li aria-current="page">${esc(a.title)}</li></ol></nav>
<article>
<h1>${esc(a.title)}</h1>
<p class="meta">By the SkillLink team. Published <time datetime="${PUBLISHED}">${dateLabel(PUBLISHED)}</time>. ${minutes(a)} minute read.</p>
<div class="lede">${(intro.p || []).map(t => `<p>${esc(t)}</p>`).join('\n')}</div>
${sections.map(block).join('\n')}
</article>
<aside class="cta" aria-labelledby="ctaH">
<h2 id="ctaH">Ready to find someone?</h2>
<p>Browse local providers, compare prices and reviews, and chat before you hire.</p>
<a class="btn" href="/">Find a service</a>
</aside>
<section class="more" aria-labelledby="moreH">
<h2 id="moreH">More guides</h2>
<ul class="cards">
${others.map(o => `<li><a href="/guides/${o.slug}"><strong>${esc(o.title)}</strong><span>${esc(o.description)}</span></a></li>`).join('\n')}
</ul>
</section>
</main>`;
    return shell({ origin, path, title, description: a.description, type: 'article', body, jsonld, published: PUBLISHED });
  }

  function notFoundPage() {
    return `<!DOCTYPE html>
<html lang="en-PH"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page not found | SkillLink</title><meta name="robots" content="noindex">
<style>body{margin:0;font:400 1.0625rem/1.6 system-ui,sans-serif;color:#0F1D18;background:#fff;display:grid;place-items:center;min-height:100vh;padding:1rem;text-align:center}a{color:#2E6B52}@media (prefers-color-scheme:dark){body{background:#0F1D18;color:#F4F1EA}a{color:#7FE3B5}}</style></head>
<body><main><h1>We could not find that page</h1><p>Try the <a href="/guides">guides</a> or go back to <a href="/">SkillLink</a>.</p></main></body></html>`;
  }

  /** Links shown on the landing page (the server swaps them in for <!--GUIDE_LIST-->). */
  function landingList() {
    return `<ul class="guide-links">\n${ARTICLES.map(a => `<li><a href="/guides/${a.slug}"><strong>${esc(a.title)}</strong><span>${esc(a.description)}</span></a></li>`).join('\n')}\n</ul>`;
  }

  function sitemap(origin) {
    const url = (loc, lastmod, priority) => `  <url><loc>${esc(origin + loc)}</loc><lastmod>${lastmod}</lastmod><priority>${priority}</priority></url>`;
    return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[url('/', PUBLISHED, '1.0'), url('/guides', PUBLISHED, '0.8'), url('/privacy', PUBLISHED, '0.3'), url('/terms', PUBLISHED, '0.3'), ...ARTICLES.map(a => url('/guides/' + a.slug, PUBLISHED, '0.7'))].join('\n')}
</urlset>
`;
  }

  function robots(origin) {
    return `User-agent: *
Allow: /
Disallow: /api/

Sitemap: ${origin}/sitemap.xml
`;
  }

  /** A short plain-text summary for AI assistants (the llms.txt convention). */
  function llms(origin) {
    return `# SkillLink

> SkillLink is a local services marketplace in the Philippines. Customers find and hire skilled, independent providers for repairs, cleaning, tutoring, design and more. Providers list their services, set their own prices and manage bookings in one place.

## How it works
- Customers browse or search services, compare price, rating, skills and availability, chat with the provider, then send a request. The provider accepts or declines it.
- Customers can follow the provider on a live map while they are on the way, and rate or report the job afterward.
- Payment is in cash after the job. GCash, Maya and card options are shown at checkout but online payments are not working currently.
- Providers create a profile, list services (per hour, per day or per job), set a schedule and reply to reviews.

## Service categories
Home & Repair, Technology, Automotive, Cleaning, Beauty & Wellness, Education, Creative, Construction, Delivery & Moving, Professional Services.

## Guides
${ARTICLES.map(a => `- [${a.title}](${origin}/guides/${a.slug}): ${a.description}`).join('\n')}

## Pages
- [Home](${origin}/)
- [All guides](${origin}/guides)
- [Sitemap](${origin}/sitemap.xml)
`;
  }


  /* ------------------------------------------------ privacy, terms and data-deletion pages (public, for Google/Facebook app settings) */
  const CONTACT_EMAIL = 'skilllink.notifications@gmail.com';       // change this if you use another address
  const LEGAL_UPDATED = '2026-11-14';
  const LEGAL = {
    privacy: {
      path: '/privacy', title: 'Privacy Policy | SkillLink', h1: 'Privacy Policy',
      description: 'What information SkillLink collects, how it is used and shared, how Google sign-in works, and how to delete your data.',
      sections: [
        { h: 'Information we collect', p: ['Your name, age, contact number, email address and location, which you enter when you create or update your profile.', 'Information you create while using SkillLink: messages in chat, service requests and bookings, ratings and reviews, photos you attach, and the services you list if you are a provider. When a provider is on the way to a job, their position is shared with the customer on a live map.'] },
        { h: 'Signing in with Google', p: ['If you choose Google, we receive your name, email address and profile picture from Google so we can create your account. We do not receive your Google password, and we do not post anything to your account.', 'Facebook sign-in is not available yet.'] },
        { h: 'How we use it', p: ['To sign you in, to show your profile to providers you hire, and to match you with services. Chat messages and reviews are checked for abusive language.'] },
        { h: 'Sharing', p: ['We share your contact details only with providers you choose to hire or message.'] },
        { h: 'Your choices', p: ['You can edit your information at any time from your profile page. To have your account and personal information deleted, follow the steps on our data deletion page.'] },
        { h: 'Questions', p: ['Send privacy questions to ' + CONTACT_EMAIL + '.'] }
      ]
    },
    terms: {
      path: '/terms', title: 'Terms of Service | SkillLink', h1: 'Terms of Service',
      description: 'The rules for using SkillLink: who can use it, how hiring and payment work, provider conduct, and reviews and reports.',
      sections: [
        { h: '1. Using SkillLink', p: ['You must be 18 or older and provide accurate account information.'] },
        { h: '2. Hiring and payment', p: ['SkillLink connects you with providers. Agreements and payments are between you and the provider.'] },
        { h: '3. Provider conduct', p: ['Providers must describe their services honestly and complete the work they accept.'] },
        { h: '4. Reviews and reports', p: ['Ratings must reflect your real experience. Abuse of reports may lead to account removal.'] },
        { h: '5. Changes', p: ['We may update these terms. Continued use means you accept the changes.'] }
      ]
    },
    'data-deletion': {
      path: '/data-deletion', title: 'Delete your data | SkillLink', h1: 'How to delete your SkillLink data',
      description: 'Step-by-step instructions to ask SkillLink to delete your account and personal information, including accounts created with Google.',
      sections: [
        { h: 'Ask us to delete your account', p: ['Send an email to ' + CONTACT_EMAIL + ' from the email address you use on SkillLink, with the subject “Delete my SkillLink account”. Include your name as it appears on your profile.', 'We will delete your account and the personal information linked to it, and reply to confirm when it is done.'] },
        { h: 'If you signed in with Google', p: ['Your SkillLink account is deleted the same way, by email. You can also remove SkillLink from your Google account at any time in that account’s settings, under the list of connected apps and websites. Doing so stops SkillLink from signing in with that account, but it does not delete data we already hold. Use the email steps above for that.'] },
        { h: 'Before you ask', p: ['Deleting your account removes your access to your bookings, chats and reviews. If you have a job in progress, finish or cancel it with the other person first.'] }
      ]
    }
  };
  function legalPage(key, origin) {
    const L = LEGAL[key];
    const jsonld = { '@context': 'https://schema.org', '@graph': [orgNode(origin), { '@type': 'WebPage', '@id': origin + L.path + '#page', url: origin + L.path, name: L.title, description: L.description, inLanguage: 'en-PH', isPartOf: { '@id': origin + '/#website' }, publisher: orgRef(origin) }] };
    const body = `<main class="wrap">
<nav class="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li aria-current="page">${esc(L.h1)}</li></ol></nav>
<h1>${esc(L.h1)}</h1>
<p class="meta">Last updated <time datetime="${LEGAL_UPDATED}">${dateLabel(LEGAL_UPDATED)}</time>.</p>
${L.sections.map(b => `<h2>${esc(b.h)}</h2>\n${b.p.map(t => `<p>${esc(t)}</p>`).join('\n')}`).join('\n')}
</main>`;
    return shell({ origin, path: L.path, title: L.title, description: L.description, type: 'website', body, jsonld });
  }

  module.exports = { legalPage, LEGAL_KEYS: Object.keys(LEGAL), ARTICLES, list, get, indexPage, articlePage, notFoundPage, landingList, sitemap, robots, llms, LOGO_SVG, PUBLISHED };

  return module.exports;
})();

// 1200x630 social preview image, served at /og-image.png (drop a file named og-image.png into public/ and delete this to replace it)
const OG_IMAGE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAABLAAAAJ2CAIAAADAIuwLAACS3ElEQVR42uzddXwUR+PH8T2Nu4cESYAo7u5avEBpKXWh3j71ljq01EsF2lJBCgVKcXeXEDSEQIC4uyeXs98f1+ZHkWQvuSR3yef9yCskc3u7s7N7+72dnZHo9XoBAAAAAND8SKkCAAAAACAQAgAAAAAIhAAAAAAAAiEAAAAAgEAIAAAAACAQAgAAAAAIhAAAAAAAAiEAAAAAgEAIAAAAACAQAgAAAAAIhAAAAAAAAiEAAAAAgEAIAAAAACAQAgAAAAAIhAAAAAAAAiEAAAAAgEAIAAAAACAQAgAAAAAIhAAAAAAAAiEAAAAAgEAIAAAAACAQAgAAAAAIhAAAAAAAAiEAAAAAEAgBAAAAAARCAAAAAACBEAAAAABAIAQAAAAAEAgBAAAAAARCAAAAAACBEAAAAABAIAQAAAAAEAgBAAAAAARCAAAAAACBEAAAAABAIAQAAAAAEAgBAAAAAARCAAAAAACBEAAAAABAIAQAAAAAEAgBAAAAAARCAAAAAACBEAAAAABAIAQAAAAAEAgBAAAAAARCAAAAAACBEAAAAAAIhAAAAAAAAiEAAAAAgEAIAAAAACAQAgAAAAAIhAAAAAAAAiEAAAAAgEAIAAAAACAQAgAAAAAIhAAAAAAAAiEAAAAAgEAIAAAAACAQAgAAAAAIhAAAAAAAAiEAAAAAgEAIAAAAACAQAgAAAAAIhAAAAAAAAiEAAAAAgEAIAAAAACAQAgAAAAAIhAAAAAAAAiEAAAAAgEAIAAAAACAQAgAAAACBEAAAAABAIAQAAAAAEAgBAAAAAARCAAAAAACBEAAAAABAIAQAAAAAEAgBAAAAAARCAAAAAACBEAAAAABAIAQAAAAAEAgBAAAAAARCAAAAAACBEAAAAABAIAQAAAAAEAgBAAAAAARCAAAAAACBEAAAAABAIAQAAAAAEAgBAAAAAARCAAAAAACBEAAAAABAIAQAAAAAEAgBAAAAgEAIAAAAACAQAgAAAAAIhAAAAAAAAiEAAAAAgEAIAAAAACAQAgAAAAAsmpwqMAc6nT4lLTUnN6ekpERVqZJIpFZKpZOjo4e7h4+3N/UDAAAAgEDYBF2MubRt144L0dGJyUlZ2VnFxcUVKpVUKrVSKp2dnD09PNu0atWja7exI0a1atmS6gIAAABgQhK9Xk8tNDyVSnUs4vgPixdHnDmVn1+gqqyUy2RSqVQqlQoSiaDXC4Kg0+m0Wq1Wp7O1sXF1cRkxZNiTjzzWuUMHqYSOvgAAAAAIhJbpXNT5b39ctHbjeq1WawiBEomkmvJ6vV6n02m0GidH51n3zHjqsScCWrWmGgEAAAAQCC3MH6tXzf3i08SkRKVSWX0OvJVOp1OpVN27dP3grTnDBw+lMgEAAAAQCC1DRUXFlz98+9V3C8pVKqVCUevlqCorXZ2d573zwUMz76dWAQAAABAIzZ1Wq33v44++W/yjTquTyWR1X5qVUvn5hx8/POsB6hYAAABA7TA8SQP5/udF3//8o16nr3saFARBJpNVqFRvz31v47Yt1C0AAACA2uEOYUPYsWf3I8/MLioukstNOc+HWq1u3bLV38tXBrcPopIBAAAAGIs7hPUuKyf702++zC/IN20aFARBoVDEJcR/9Nl8nU5HPQMAAAAgEJqdpStXnIw8ZWVlVR8LVygUO/bs2rBlE/UMAAAAgEBoXjKzsn5dvsQkzw3efv9JpSWlpUtWrigqLqa2AQAAABAIzcjfmzempqfXXyAUBMHKyupYxMmTkaeobQAAAAAEQnOhVqu3bN+mUavrdxdKpcUlRbv27WF8IAAAAAAEQnMRdSk6PjG+Xm8PGigVyn0HDpSUlFDnAAAAAAiEZuFybGx6RkYDBEKZTBaXGJ+clkqdAwAAACAQmoXE5MSSslKJRNIA76XRamOuXKbOAQAAABAIG59Wp03PzJRJZA3zdnq9PiExkWoHAAAAQCBsfGq1pri4WCKVNNg75hcWUO0AAAAACISNT6fTqjVqoeHyoKBSqah2AAAAAATCxieXya2UVg05FYStjQ3VDgAAAIBA2PgUCoWTo2ODBUKJROLm6kq1AwAAACAQNj6JRNLC11eva7hAGNgmkGoHAAAAQCA0C61btnJydNTpdPX9Rnq9Xi6XBwcFUecAAAAACIRmITwkzNfHV6vV1vcbaXW6jmHh3p5e1DkAAAAA8eRUQf1p2yYgpH3Q1evX6vuNKisrhw8ZasOgMqh/LcOCioqLxJQc1G/Axj/XNKWVtKzF0pCoCgAAxOAOYT2SyWUT7xqnUCjqdWgZrVbr6eExdMAgqURCnQMAAAAQjzuE9WvSuAkLflwYHXNJLq+vqlZrNMMHDenWpSu13SRlZGVGREbGxF6JvXY1NT0tOycnLz+vQqWqrKyUSqTW1ta2NjbW1tY21tbOTk4+3j4+3t6+3j4+3t5+LVoEtwtycnSkDgEAAEAgbBy2NjbPPj776Zdf0Ov1knq4g6fT6ZydnB6+/0ErpdLiKqekvCwuI6WwtFjM/VMHW9s2ni2c7ZtLvDl74fzfmzZs373renzcncpoBa26RF1cUlzNcny8vUPaBwW3DwoNCu7WuUtw+yAJd5Kbhz0H9k994D7x5d946eU3XnqFegMAgEAIE5s0bvym7Vs3bd9qY21t8oWrNer7p88Y1K+fBVWIVqe9mHh1zeFdZ69fLi4vUWu1gohEqJDLbKysO7RqN6Xv8O7twqwUyibZWnQ63brNG7//+cdzURdMssD0jIz0jIx9hw4a/uno4Nija9ee3Xr06t69d/ee1vXQJgEAAEAgxP9zsLd/57U3omMuJaUkm7bjqEql6t2jx+sv/c+CaiM1N+uXnX+vP763Uq2WGAiCIOKWlb5CyCsuSsnO3H3uxNCOPZ4dd19b35ZNrKlEnj3zypw3TRUFb6uouGjvwQN7Dx4QBGHpj4snjh3HEQoAANCcMahMQ+gYFj7vnfdtbGxMOAWFSqVq3arVpx/M83DzsJR6iM9IfeXXL1Yd2q7T6RRyuVwmk0mlUqlUKqn5vzKpVC6TKeRyiSBsP330f4s/PxV7scm0EL1e/+X3C0ZNmVCvaRAAAAAgEDaOyeMnfP7hPDtbW7VabYI0WFnZwsf3hy++6dmtu6XUQEZ+7mtLvjpzLUYpV9TxMTZrhfJqeuKcZd/GJMc1gbah0WiefPHZjz6b3wBTVgIAAAAEwsbx0MxZ333xtaeHR10yoV6vV1VWhgUF//r9oqEDB1nKtpdXqr7fsvJifKyVQmGSBSrliuScjM/+/q1MVWHRrUKv1z/xwrNr1q/jAAEAAACBsImbNnHyisW/d+/StbKy0thYqNfrK9WVWq123KjRf/62bFD/ARa04Weux2yPPCyv873BG8ll8sirl7ZFHrLoJvHZgq/Xbd7IoQEAAIBGwaAyDa1vr94bVq758bdflq9eGZ+QIJFKlTXdNNPr9YYhWDqEhj9478zHH3xYYaL7bA1Dp9NtOrGvtKL81qFBNVqtWquWSmr4YkKr0ylkcsV/h+SRSCSV6sqtEYdHd+1vb2NriY3hXNSFzxZ8xUEBAAAAAmEz4uLs/Ob/Xhk/eszGbVu27dp5LuqCXhCk/464KRj+X683REGtVmttbT2gT9/xo8dMHjfRr0ULi9veovLS45fPK+U3h1itVhviHzCiSx8HG7vqbxyWV6oORkWeuX5JKkiEG4rKZbK4jOTY1MSubUMssSW8/PYbPDcIAAAAAmFzFB4aFh4a9tgDD1++euXw8WOnzpyOi48rKS3T63WCIEilUmcn53aBgX169Ozfp19A6zauLi4WuqWJmWmFpSU3dRbV6nRBfq0XPPlGCzdPMQuZ1Hvo28u/PXgh8sb7hDKpLLMgNzU30xID4d6DB06fO8uBAAAAAAJh8+Xl6enl6Tmo3wBBEHQ6XVFxcUlJsUQqdbB3cHRwaBrbmJGfc+svNVrNtAGjRKZBQRBcHZzu7jsi4spFtUZ9Y7bU6nS5xYWWWC2/LFti7EucHB0H9us/oE+/tgGBrVu2dHZytrWxUSqVFRUVpeVlWVlZ6ZmZ1+KuRV++fD7qQvTlmGZ7+zEp+grnFvYRAAAgEFoYqVTq7OTk7OTUxLarUqvR6/U33SHU6/Xujs5GLcfNwUkhk1Vq1DcuSCKRqDVqi6uTgsLCvQf2iS/v4uz89iuv3z99hrW19a1/tbW1tbW19XBzDwsJHT54iOGXJSUlJ09H7t6/b/f+vdfj4zi+AAAAQCCEGdHr9c1224+eOF4pepjZwDYBG1au9m/hZ9Rb2NvbDxs0eNigwfPf/zA65tJfG9av3bQ+JTWVhgcAAIAqTDsBNIITkREiS8pksqWLfjY2Dd4kLCT0/TffvnA0YtXvy0YOHWbCyT8AAABg0bhDCDSC2KtXRZYcMmBgeGiYSd5UKpWOHjZi9LARsdevLVj0g5VSyY4AbisuIX7n3j1nzp+7dOVyVlZWUXGRTqe3sbHxcHdv5e/fKbxj3169B/UfoLSoGYAAACAQNj6tVlteXl6prtRoTDPah0wmVSiUNtbWCq5LLEpicpLIkgP69DP5u7cPbPvDF1+bW50UFhVNum/62Qvnxb/E0cFxzdI/enfvcdPvW4YFFRUXiVnCoH4DNv65hgbZ8OppH9VxsWqN+u9NGxf98vP5i1G3vkRdrC4qLroeH7fv0MGvF37n5Oh437R7nnviKV8fH/OsZBMeUwAAAiFqLysnO+by5Wvx15NTUjOzMvPy80tKS1WVqro/QScRJAqlws7WzsXZ2dPd3c+3RUCbgOD27Vv5t6TazVxefr7Ikl6ens2hQmpx5eru5rbuj1Udw8JpTjCJfYcOvvbuW9fi4sQ32kW/Ll6y8o+3X37tmcefNLee2BxTAAACYWPS6/WZWVm79u3dvX9PTGxsTm5uXn5eWXm5VCqV/jMDvWkuHfSCoNfr9TqdVqezUipdXFzcXFwDWrUeOmjwXSNHt/T3l8sbfxfLZbJb069Or5fLZEYtRyGT6w3+uxyZ1PIehS0tLxNZsqi4uMkfLwWFhZPum34u6oL4l/j6+GxYuaZ9YFvONqg7VWXlG+/N+X3F8lq8try8fM7cD45FnPz1u4U2NjYcUwAAAmFzV1pWdjzi5Iatmzdt25JfWKjVagRBkEllUqnU3s6uvlNoYWFhfn7+1evX9hzcP/fzT4cMGjR90pQBffp5uLvX94an52UXlhVXajQ6ne6mPyVlpTvY2t2Uga0UyoTMtHNxl8W/xfX0ZFtrG6lMJr1hUUqFMqsw/9blSCRSK4XCyc7Bx8XdDNuJ+PvDJ05FPPHQI6TBGwW0brPxzzV1HGgHMMjKyb7noVlG3Um71bZdO+599KHVS5abw6O5HFMAAAJho13ib9u1c9mqFfsOHSwuKbZSWsmkUpm04S4OJBKJTCaT/XvbrUJVsWnrlq07tvfp2fveqdPumXK3rY2tyd+0uLx0z7kTEbFRcekpOUX5KrVao9PedPdTKpHKZTe3NFuZ7Jdd625Nj9VuoFQukyn+uyg7mWxzxMGNJ/4zp59eEKQSqY3Syt3Rua1vy/6hXUd16yc1pw5dNtbWZWWibhJu3r4t5srlkKBg0qBBaHDI+hWrvDw8Oeeg7lLT0ibeN018N9FqHDhy6M333/nq4085pgAABMLmKDrm0rwvP9tzYH9RUZFSqbS2sm70VZJIJEqlUq/XHzp25NSZyBVrVr318muD+w+QmqiDpU6v33Xm6K+71l9NSyxTVcilMqn0Dl1hJf/879YQLRj1HKWRyykqK07LyzoXd3l75OHNEQeeG39fiH+AmTQYDzf33Lw8MSXVGvXUB2f+teSP0OCQppcGJ9477bajd9xJt85d1i5b6eLszDkHdZeTmzvunrvjExNMtcDf/lg2duTo4YOHcEwBACwI8xDWVXFx8TcLvx87bcr6LZsqKiqsra2l5vRIm0Qisbay0up0x06euOeh+994/530jHQTbHV56XebVrz++1eXkq7pdDobpZVCLjf0jL0NiVQqkdzuv1LjGLkcmVSmlCuslVZqrXb/+Ygnv/9g44n9ZrJfWrdsJb5walraoLGjXn3nrevxcU3mwKnFleuAvv02/fkXV64wifKK8nsenmXCNGjwxvtztFotxxQAgEDYXCQmJz354nPvfvxRXn6eldJKaq6jm0glEqVSWalWf/fzokeffSopJbkuS9PotIu2rl68c61OL8hlcvOf5VwqkSgVirzioo/X/Lzu2B5zWKWO4caN46fWqBcv/b3boH5Dx4/58vsFp86cVmvUzSoNjh424q+lK+zq+UFcNB8RpyNPnztr8sVei4vbtH0rxxQAgEDYLBw9cXz6Q7P+3rTB8PCe+a+wRCJRKpS7D+x7+e03S0pKar2cNYd2LNu3WSKRSs0+Ct5IJpUWl5d9vWHZsZhzjb4y/fv0rd0Lz5w/99Fn80dMGtcyLGj03RPf/ODdNevXxV6/VvdZTBpMfkHBhBlTjbpynTpx8h+Lf7O2suK0A/P36/KlHFMAAAvCM4S1tG3Xzpfeei0pJcV8xhkXmQltrG127t3918Z1D898oBZLSMpO/233er1lTvagkMmziwq+2fhHiF8bFwenRlyTvj17u7q4iJ+N8Fbl5eUnTkWcOBVh+Ke9vX2n8A5dO3Xu3qVrjy7dzHam7PyCgon3TrsQfVH8Sx6eOevLefOlUr69gmU4dvJERlamt6cXxxQAwCLweVAb23fveu61/6WkpprDCONG73KptFKt3rJzR2lpaS1e/vfR3Wm5WXJLuCN6W1ZyRVRi7OaIg427GnK5/L5p95hwgSUlJUdPHP/up0UPzn48tFfXTv16vfDGK5u2bS0vL7foNPjCU898/clnXLmiAbTw9X3hqWd2rNsUfeJ05rXEmIizG1aunnH3NGNnc9XpdAeOHOaYAgAQCJusfYcOvPD6K2kZGQqFwkI3QalQnDt/Pr+gwNgXZhfmnboabTmdE29PJpGtPrRDpa5s3NV49vEn6+/2cmJy0tKVKx6Y/VibTqEPzH5s1769jTXQRV2uXOe8+sYHb87hnIN6PyfIZC8+9eyZQ8c/eHNO7+49Wvj6WimVPt7eg/sP/PHrb7ev3dDC19eoBR47eYJjCgBAIGyarl6/9vLbb6Smp1nivcEqEokkryC/0vhElJSdHpuSYOz35WbX6CWSzMLcU7HRjbsa3l7eLz/7Qn2/S0VFxaZtW6c/dH+XAX1+XvKbqrJxYrCxV64SieSzD+e98twLAlDfJwSp9JfvFr7/5tt3Oqv36Nptze/Ljfr65uKlaI4pAACBsAkqLil+ec6bMVeuWO69QQO9oLexsanFQDhpeTlFZSWWNZbMba+MKipV5+MvN/qKvPT0s3179W6Y90pKSX7t3bd7DO6/aVtDD4GYX1Aw4d6p4q9cZTLZoq8WPPHQI5xz0AA+fvf9yeMmVF8mLCT0hdnPiF9m7PVrHFMAAEvBoDJiqdXqz7/9Zs+B/Va1HZZNp9NptFqtVqPT6fR6I+dkv32wESSCRCqVymQyuVwu/pkQrUYb3K69k4OjsW9YVFYisfQ0KAgSQVBrtFkFeY2+JjKZbMXi38fcPfHy1dgGi4UPzH5s6sTJC+Z/3jDDzefl50+8b1pUtNgbJkqF4rcffho3egznHDSArp06P/nwY2JKTp04ef7XX4hcbElJSUlJib29PccUAIBA2HQcizj567KlMqnU2ESk1Wp1ep0gSDzc3Lt26hTcLsjH28fJybHuo3TqdLqS0tKs7KzY69fOXjiflJysF/RSibT6W396vV6j0QwfPMTR0ehAqNVqBQsPhHpBr9Pp9IJOqTCLTr8uzs5b/1p/z8OzIs+eabA3Xbtx/ZVrsev+WOXh5l7faXDCvdPEd5+ztbVdsfi3IQMGccJBw/j43Q9EntLbBgQ4OzkVFBaKXHJWTnZ9BEKOKQAAgbBxlFdUzPvi07yCfKMeHdTp9ZUqlZubW+/uPe6bek+/Pn0c7R1sbW1NvnoVqorikpKoixdXrl1z4Mih1LQ0uVx+p1ioqqzs3KHj9MlTm+Eoc1qdVqfXtW/R5rFRU/qHdDGTtXJzdd22dsO7cz/8acmvDTadYFR09JT7Z2z/a0M93cQQBKGgsMCoK1cnR8c1S//o1a0HJxw0jHaBgb179BRfPqB1mzPnz4ksXFpaxjEFACAQNh0rVv95LOKEUWlQo9UoFcpx4yfOfvTxgX371evqWVtZW1tZDx00eOigwdExlxYvW/LXhnX5+fnKW1a4srKyha/vvPc+aBsQ0Nx2YqVG7ergdHe/ETMH3+Xl7GZW66ZUKOZ/8NHkCRNef3fOuagLDZYJX3rr9cXf/lBPyzdqmmwPN/d1f6zqEBbG2QYNZurEKUaVN+qOeoWqgmMKAGARGFSmZplZWUtXrdDpdOJfoqqs9Pb0+mb+5798v7C+0+BNwkJCv/74099/+Kl7125arVatVqtUKpVKpVartTpd7x49f//hp+GDhtR6+ZJ6JUgEQdDp9WqtRq3R6PS6uleIXq9XazR6QRjWqdd3T775v0kPmFsarNKrW48DW3eu/OX33t0b6Bv9vzas23foYKNveAtf321rN3DligbWt2cvo8o7ODiIL9y4E71wTAEAxOMOYc227Nh+7sIFhVzsyKJqtbpjePhPX3/XuUPHRllhiUQycuiwfr377Ni9c/eB/fGJCRKJpLV/yzEjRw0fPNSuDn1WR3btG+Tfpv5GGdVqdcXlpZn5OdFJ16+kxCflZJSUlynlilqPZKPVafWCEOzf+rFRd4/s0k/+bzdanV6fV1zg7uhihu1t7MjRY0eOvngpetW6tes2b0xLT6/Xt/vw04+HDmzM54sC2wRsXLnGr0ULTjVoYB3Cwo0qb2dnaxHbxTEFACAQmlJRcfGGrZs1Go3IwUUr1ZXdO3dd/O3CoHbtGnfN7Wxt7544+e6Jk024TG8Xd28X94ZZ/4LS4hOXz28+efBYzFm1RmPsJBl6vV6j1bo5Ot0zcMz0/qM8nV2r/pSam/nrrvVKmfyN6Y+ZbcMLDw2bGxo2d857UdHRew7uO3ri+MnIyOKSYpO/0bmoC6fOnO7RtVujbGZocMiGlas93T041aCBeXl4Ojs5GfUSMxmJimMKAEAgbFCXLsccPnFUKe7pQY1G08q/1aKvFjR6GmwCnO0cRnfrPyCs24GoUws2/ZGcnaEUd5NWLwgajVohVwwI7/rsuPs6tP7/faHRaredOvTr7vUX4q/cO3CsRdRDh7CwDmFhLz39nE6nuxx7JeLM6YjTkafORF6LizPVCDQbt21prEAYFhzi7upGa0cjnGGMTIOCIMjlFvCJyTEFACAQmtjGbVtUqkoxw8no9XobG5vPP5wXFhJKvZmKnbXNXT0GBvu1mbPsuwsJsfKa7hPq9DqdTh/iHzhr6LjxvQbLpP9fPvLqpd92rz98MVKn1yvlCosbZFUqlYYGh4QGhzx03/2CIOQXFJw6c/p4xMmjJ4+fPX9erVHXesn7Dx9qrI36a8M6a2vrbz/9ognMbwnLYtQDgQbG9lPgmAIAEAgtnlqj2b1/n1zcRYBKpXpw5qzRw0dQbyYX6OM//+GXXvvty6iEq4o7fEmv1+vVWq2Trd09A0fPGDTW54aurTlFBUt2b1h/fG9eSaFSrpAKgkarsfQ6cXF2Hjl02MihwwRBKC4p3rVv74atm7ft2lmLoSwux16pqKiwtrZulA1ZvmqllVL5xdxPaOdoSHa2dsa+xFK+ReKYAgAY9wFHFVTj4qXotPQ0Md+zqtXqtgGBTz70iEX0KbJErTx9Ppj5tLuTy22HHq3UqKVS6fDOvX5/ce6Lkx6oSoMqdeXao7sf+ead33avLywrUYoeGciyONg73D1h0vKffj1/5OS9U6cb+3KtVpuYktyI6//LsiVvfvAujRzm/nkpsZhPTI4pAIB4pJfqnDgVUVZeLrLjzV0jR4UFh5h8HYpLiuPi44tLSjQajdC0uwDp9XKFwt3NrV1A4G27ZgX7Bzw1dvq81T8LkhtfpFdrNR1at79/8F1jew6U/6ePaPTyfZv2nDspCIJcLpMITb8DlV+LFou+WtCvV+/nXnvZqCcM0zPSg9o25oOvi35dbKW0ev/NtzntABxTAAACobmIjrkkpiudTqezt7ObYfydmeqVlZf9vuKPLTu3JSUll5aVajTapp4HBblc7uri0r5duycffnRI/4G3lhnbfeDmkwfPxl1WyuU6vV6j1TjZ2k8bMOq+QWN9XP9/VL3cooJfd6/fdHJ/TmGBlULR3Nrt/ffceyLy1B+r/xT/ktLSMtOfXORyjcaIrrnfLPreykr55v9e5cwDcEwBAAiEja9CpUpOTRVzk0Wv1wcHBZt21sH0jPRnXnlp9/59arVaJpdLm83wANk52RdjLh08cvjlZ59/6elnZbL/NFEnO/vxvQZfSLii1ekUcvngDt2fuWtGsH9AVYHyyoodp48s3rEuITNVKpU0wzRoMPvhR40KhPXxUGXfnr39/fxWrFkl/iWffvOVUql8+dkXOP8AHFMAAAJhI8vNzc0vyJdKa05iWp12cL/+JhzSLb+g4H9vv7Ft104rK6vGGuqjschkMoVCUVJSMvfz+ba2tk8/+sRNBbq3C/V19SwqK3l2/L0zBo6R35AYI2Iv/rF/y4ELETq9TtG8H+YMDw2ztrauqKgQWb4+mplEIvn20y+Kios2b98m/lUffTbfSmn17BOzOQUBHFMAgAbAoDJ3VFBUWFRcLGZYOZ1W17ljJxO+9aZtW7bu2K5UKpvtuOEymUyr1X2+4JsrV6/e9KcAbz8fV4/yygpvZ/eqNJhfUvTFuiUvLf5s15mjEonkxtkmmi1nRyOmWbOzsa2n/fjr9z8OGTDIqFfNmfvBz0t+Yw8CHFMAAAJhYyotLS0rLxMzEolcLvdv4Weq9y0pLd2ya4dKrba4ifJM3DRlsozMjMVLb76IkUllbbxblKlUP27/K7eosFxVsfXUofu/eOO33esLS4usFEqL2Lrlq1a+M+/DzOyselq+VqvNycsVX97H27ue1kSpUKxY/JuxE9+//t6cJSv/4CwEcEwBAAiEjUatVqvV6hrv0el0OgcHBxvT9bjLK8i7fPmyork+/FZFIgh6vf78xajS0tKb/uTh6GKtUF5Kvr5g4/I3ly54e+mChMw0hUxuQTcGS0pLv/tpUae+PV9++43Y69dMvvzDx4+KH3xCIpH4me4bjVvZ2tr+tXRFqDFj8Or1+pfefO3PtWs4EQEcUwAAAmHj0Ol0Op2ogfvlMpkJ+3Zq1JrislJpc+0s+p/WKZWWlpUVFBbe9HsrhVKQSBQy+brje3acPqLT6+Uyi+wjWqFS/bp8ac8hAybdd8/m7dsq1WqTLFar1X7+7Tfiy7cLCLRS1u+dVWcnp/UrVrVp1dqo69dnXnlp7cb1HAgAxxQAgEDYGFUjk4nstFmpVmt1OlO9r62trY+Xl1arZRfodDo7W1tnp5ufhSurrDBMsieVyqwUTeFJywNHDs168tHg7p1efeetE5GndHVoTmqN+n9vv370xHHxL+nRrXsDbKOXh+fGP9cY1TdVp9PNfun5Tdu2ciwAHFMAgHrCKKN3ZKVUWimVNc7uLZVKi0tKystMNo2bu6tbnx69Tp8928x7jeoFQSKRBLcPsrOzu+lPmfm5Op1OJmYEWIuSl5+/eOnvi5f+7u7mNmrYiMH9B/Tr1cfXx0f8Eg4ePfzhp5+cPnfWqPcdOnBQw2xgSz//9StWj506KS8/X+RLNBrNo88+teynxWNGjOKkVK/mf/3l/K+/NO0yd/y9sXePntQtxxQAgEBokezt7GxtbWsMhIIg6HS6uMSEnt17mGaXyOUzpk7bvGN7Wnpac86EOp3Oxdn5ofvuv+n3lWp1Una6Tq9vwtuek5u7Ys0qw2xjLf38O4SFhQWHtAts28LH19fHx8nRycbGRqlQVFRUlJaXpaWnX4u7Hnn2zO79e6/FxRn7XtbW1mOGj2ywTQtu1/7v5X+OnzG1pKRE5EvUGvWDsx9f+evS4YOHcF4COKYAAATCBuLi7Ozk5CQmeMik0lNnTs+4e5qp3rpn1+5vvPTyq3Pe1Gi1zXOsUZ1OJxH0z89+ulvnLjf9KSY5LjUnUy5rLtWSlJKclJK8deeOelr+vXdPs7W1bcgt6tKx06pfl0594L4KlUrkSyrV6vsff3j1kuWD+g3g1ARwTAEACIQNwc3Nzc3ZRSfiWT6pTHbo6FGNRiM33WToD8+cpdaoP/7i8+zcHEEQms8YM4Zbso4ODs89+fSLTz17a4GIqxfT83OVcpquKY5/ufyFp55p+Pft36fvkkU/3//Eo+KHQq1QqWY88uDfy1b27dWbHQdwTAEACIT1XzUyeSt/fzE36KQSSXxSwpETxwf3N9lXrVKpdPbDj/Xr1efXZUsizkSWl1foTDdujdmSyaQ2NrYdQkIee/CR7l263logqyB3S8RBKSOwmsjzTz7dumWrRnnr0cNHLvxywZMvPqsX3fu3vLx82kP3r/9jVc8GGQUHsCwcUwAAAqHpdQzvaGNjo9Foqo+FEomkrKxs5drVA/v2M20Pzw6hYd/M/7y8vDw7N0et0TTtHKQXBKVc4e7mbmNzx0kdVx3aEZuaoJQraJx1Fx4a9tqL/2vEFZg+eUpRcdErc94U/5LS0tKpD8zc+OeaLh07sQcBjikAAIGwfvXs1t3WxraouKjGklKpdM/+/afOnO5loqFlbmRjY9PSz5/dcTj69IoDWxUyGq0JeHl4rv5tmbWVVeOuxmMPPFRQWDj38/niX1JUXDR55j2bV/3dISyM/QhwTAEA6oh5CKsT3L59QOvWOn3NfTXlcnlaeto3i76vrKyk3urDqasX563+ubisRCKhw2hd+bfw27Z2fQtfX3NYmVeee+HZJ2Yb9ZKCwsJJM6dfjr3CrgQ4pgAABMJ6JJFI7ho1RuQc8VbWVlt37fx9xTLqzeQOXoycs/z7pOwMRVPpLOrs5NRYyXbowEF7Nm0NbBNgPrUxd857s2bcZ9RLcvPyJsyYdvX6dY4OgGMKAEAgrEdjRox0tHcQ84y+RJDodbp5X3y2e/9e6s1UcooLvtu88vXfv07OSmtKnUXvnTo9JuLM/Pc/7N2jp0wma5g39XT3+Gb+538v/9PLw9PcKmTB/M8njh1n1EuycrLHz5gan5jAYQJwTAEACIT1pW1A4IihwyoqKsQUlslkObm5L7zx6t6DB8xk/VWVqpS01NT0NMvqy1pRWXkx8eqSPRsf/nrOwq2rS8vLFE1uIBlvL+/Zjzy+4++N185eXPztDzOmTK2/PpxtWrWeO+e9s4ePP3Tf/ebZ51YqlS7+buHQgYOMelVGZsb4GVOTUpI5UwEcUwCA2mF8jhrY2thMGDNu++5darVazAiiSqUyMSnpqZdf+PS9jyaPn9CIa56YnLTszxWnz53Ny88XJBIXZ5fe3XvMnH5PXcaniUmOi7hyUVZvk8Lr9fqS8rKswryUnMz4zNTUnEyZTNrkpxx0cXaeNmnKtElTBEFISEo8HnHyzPlzZy+cvxhzSeQ3EbclkUjaB7YdPmTouFFjevfoaf7PXioVihWLf5903z0nT58S/6qU1NTx90zdvnaDr48P5yuAYwoAYPRFo/gJi5qtktLSaQ/OPHDkkJVS7JCMarXa3s7+iYceefaJ2V6eDd09r6i4aM36v7/4bkFSSrJWq5VKZYIg6HRauVzRyt//ndfevPfuabVb8rK9m+atWWytUNbfymt1Oo1WIwiCTCqT11tfyopK1bT+o+Y+8Jw5NzydTpeUkhx77VpcQlxKWlpqWlpGVmZ+QUFBYWFpaWllpUqt0Riu+ZRKKwcHe3dXNw9395Z+/oFtAoLate/epauzkxPHLwAAAKrBHcKa2dvZPf3YEyciToqPzgqFolxV/uX3Cw4cOfjYgw/fNWK0u7t7A6xqWXn53oP7f122ZO+hg4Jer5ArlDeEN71en5Sc/OwrL+q02pnTZ9Tm+wOJRK/X1+uXCFKpxEqqbIj9avaDlUql0tYtW7Vu2UoQhnEYAgAAgEDYaMaOGDVmxMj1W7dYKcVmFalEqlQqT587F3Xp1Z+X/D50wKBxY8aGB4dYWVvLpFIT9t/TarVqjSYuPn777p079+89H3WhsKjotvPLSSQSuVxeUaGa+/mn4aFhncI7GPteTrYOgl7fBCZ+kEilVgpmtwcAAACBECLIZLK3Xnk98ty51LRUhTFBQqlU6vX6s+fPnY+6sPDXn11dXILbB/m38HNxcZbL5HW81abX64uKitMy0i7HxmZmZlZUqtQatUKuqH62cYVCcT0+7s+1a8JDQo0d39LDycVKqdRbwN21autNEBRSmaeTKw0bAAAABEKIEh4S+r9nnn3j/Xd0Op2Y0WWqSCQSpVIpCIJGo8nMykrPyNCZrtelRBCkUqlUKpVIJBKpVORTjkql8tDRI/kFBe5ubka9nb+Hd1uflldSEhSWPNCLXq+zUlqFt2pLqwYAAACBEGI9fP8DkefO/rH6T2sr69qEN4khtTX+VB8ymex6QnxJaYmxgdDXzbNr25BLSdcVgkUHQsHVwalb2zCaNAAAAJo55iE0gpXSav57Hw3o019lUXP63ZZardbpdEY3F4nkngGjfVzdtca/1nxotZrJvYdYix4zFgAAACAQQhAEwd3N7dtPv+gUFl6XCeIanU6v9/LwtLauzX3O9i1aTx8wWqPVWmoS1mgCfVpO7MO4nQAAAACB0HghQUE/f/tDWEio5WbCSpWqe9duLs7OtXv5QyMmje3eX6VWW9wklhqt1t7G9vmJM31dPWjJAAAAAIGwNjqGhS/9cXGPrt1UlZUWF4p0Op2Dg8OU8RNtrG1qtwRbpfWrdz88smtftVZjQZuv1emsraxenDRrZJe+tGEAAABAEATZ+++/Ty3UgqeHx+ABA+Pi42OvXRUEwRyGihGZBlWVlfdPn/H0Y08o6jARn4ONXe/gTkVlpVdS4ys1WokgmO3khHq9XqvTarRaXzfPt6Y/NqXvcAnNFwAAABAEQRAkFneDy6yUlZfP/Wz+r38sLSouFj9nfWNRq9Vyhfzu8ZO+mf+5o4ODCeKlXrfvfMSSPRtiUxIKykoEQZCaUyzU6/U6vd7O2sbL2W1QeI8Hh09o4eZJowUAAAAIhKa0afvWzxZ8FXn2rFKhMM9bhXq9vrKyslXLVi889fRD982yqdVwMndMxaqK4zHnLiXHpeVmlVaUa3RmMd6MVCq1VVq7OjgF+bXuEhDc2qsFDRUAAAAgENaL9MyMn37/denKFZlZmRKJRK5QmMmdMo1Go9VqnRwdJ9417uXnXmgf2K4e30urqdRodHqzmJFCIpEoZHKlXEHjBAAAAAiEDSH2+rWffv9l55491+PjJBKJslE7kWo0GrVG3cLHd2Df/k8+/Fifnj3ZQQAAAAAIhPXr4qXovQcPbN65PfLM6Uq1Wir5f0L9DL6iN/znBoJEEhYcMm7UmGGDB/fr1YedAgAAAIBA2HAKCguuxcfvO7B/76ED8QkJpeVl5eXlKpVKrVbrBcGQDU2RBfV6Qa+QK5RKpY2Nja21ja+Pz8B+/UcOGRYaHOLh7s6OAAAAAEAgbEw5OTmXYq9cj7+ekpaWk5NTUlaqVmsEU9S8XC63tbFxd3Xz9vYOaN06NCjYr4UfFQ4AAACAQAgAAAAAuCMpVQAAAAAABEIAAAAAAIEQAAAAAEAgBAAAAAAQCAEAAAAABEIAAAAAAIEQAAAAAEAgBAAAAAAQCAEAAAAABEIAAAAAAIEQAAAAAEAgBAAAAAAQCAEAAAAABEIAAAAAAIEQAAAAAEAgBAAAAAAQCAEAAAAABEIAAAAAAIEQAAAAAEAgBAAAAAAQCAEAAAAABEIAAAAAAIEQAAAAAEAgBAAAAAACIQAAAACAQAgAAAAAIBACAAAAAAiEAAAAAAACIQAAAACAQAgAAAAAIBACAAAAAAiEAAAAAAACIQAAAACAQAgAAAAAIBACAAAAAAiEAAAAAAACIQAAAACAQAgAAAAAIBACAAAAAAiEAAAAAAACIQAAAACAQAgAAAAAIBACAAAAAAiEAAAAAAACIQAAAACAQAgAAAAAIBACAAAAAIEQAAAAAEAgBAAAAAAQCAEAAAAABEIAAAAAAIEQAAAAAEAgBAAAAAAQCAEAAAAABEIAAAAAAIEQAAAAAEAgBAAAAAAQCAEAAAAABEIAAAAAAIEQAAAAAEAgBAAAAAAQCAEAAAAABEIAAAAAAIEQAAAAAEAgBAAAAAAQCAEAAAAABEIAAAAAAIEQAAAAAEAgBAAAAAAQCAEAAAAABEIAAAAAIBACAAAAAAiEAAAAAAACIQAAAACAQAgAAAAAIBACAAAAAAiEAAAAAAACIQAAAACAQAgAAAAAIBACAAAAAAiEAAAAAAACIQAAAACAQAgAAAAAIBACAAAAAAiEAAAAAAACIQAAAACAQAgAAAAAIBACAAAAAAiEAAAAAAACIQAAAACAQAgAAAAAIBACAAAAAAiEAAAAAAACIQAAAAAQCAEAAAAABEIAAAAAAIEQAAAAAEAgBAAAAAAQCAEAAAAABEIAAAAAAIEQAAAAAEAgBAAAAAAQCAEAAAAABEIAAAAAAIEQAAAAAGAe5FQBAECMo5fOPr1wrpiSA8K7fT/7LdYWtHYAMH/cIQQAAAAAAiEAAAAAoDmhy2jNXvvtq51njjb8+9rb2B79fDn1DwAAAKCecIcQAAAAAAiEAAAAAAACIQAAAACAQAgAAAAAIBACAAAAAAiEAAAAAAACIQAAAACAQAgAAAAAIBACAAAAAAiEAAAAAABzJKcKTOu9+56a0nc49QAAAADA/HGHEAAAAACaKe4QwiyUV6qiE6/FJMddTUtMz8vJyM8pKi9VVapU6kq5TG6ttHK0tfNx9Wjh5hnqH9ihdbtg/wCpRGI+65+YlXbo4ulLSdevZ6TkFOaXqsorNWobpZWjrb2Hk8snD77o5+7FXq4jvV5/JTXhWMy5mKS4xKy0rMK8MlWFRqu1s7ZxdXAM8PILb92uf2iXIL82TbhJFJQWX0y8GpMcH5eenJGfk1mQW1pRXl6pUmvUCrnCWqG0s7H1dHL1cnYL9PEP8W8T3qqdq4MTO5GzmUhFZSWHo89EXIm6mpaYnp9TUl4mkQgONnaezm7Bfm26BIYM7djT3sbWqGVeS0vaH3XqUuK1a+nJBaXFpRXlcpnM3trWx9WjrY9/l8CQQR26u9g7NsmzVmZB7rGYc2evx8RlpKTnZZdUlFdq1NYKpbO9Yws3zxD/gO5tw/qEdFLKFSZ/65zC/OScjOSczLTcrNzigrziwvySorziwjJVRaVGXalRV6rVWp1WLpMr5HIbK2tXe0cXe0dfV89WXr5tfVp2bNPeyda+vuunTFVhOFgSstJSczJzigsKSovLKsrVGo1Gp1XI5EqFwkqutFYqne0d3RycXR0c3RycW7h5tvTw8ffw9nJ2k5jTlQBAIESDmrvq57+O7BRT8oP7n5nUe2it3+hc3JUHv3pLTMnwVu1WvDrf2OUXl5duPXXowIVTp69dqtSob1vG8NFVVFaSkpN5ShA2HN8nCIKbg/OQjj0m9h7asU37Olbm0Utnn144V0zJAeHdvp/9n9rQ6rQ7zxxbumfj5ZT4W8uXVpSXVpSn52WXVpQJgjDj01djkuPEvNH6OQsCvP1qvUXL9m76cv1SMSWfGDPtmbtmNEyjrUs9l6kq/jqyc+2RXUnZGbe9hC0qK0nITNt3IeLbTSva+baaMWjM5D5DZVKZmTcJ8bIL8zadPHAwKjIqIVan19+2jEpdqVJXFpaVpOVmVf1SIpGEtgwcHN59Qu8h3i7ujXjWauCd2PDM4Wy29dSht5YuqF3TjctI+X33+u2RR9RazS1NqyCnqOBS0vV1x/Z8JFeM6d7/yTHTW7h5Vv8WWp1226nDv+/ZcD09+dY/qdSVucUFFxOvbjixTyaVDerQ/YnRU0P8A5rMx/S+CxGrDm6LiL2ov+WALVNVlKkq0nKzTsVeXLZ3k72N7d19Rzw0fGJdvrsprSiPTU24nBJ/OTk+JiU+MSutolIl5oWGNllaUZ5TmH/j7yUSSYC339COPUd07RvUorXJv3fYcfrozjNHz8Vd1mi11a9biVAmCELqDae1KlYKRStP3yC/NkEtWgf5tW7forWznQOXiACBsLm4u99wkYFwa8ShugTCbZGHRJac0neYUUtOy836ecfabZGHVerKWqxYbnHB2qO71x7d3bFN+6fvmtEnuFPD74XLKfHv/fHDba/7b2K4HLh30Nh3//hezJLXHdvzypSHar1iO88cE1NMIpFM7DXE/Fv7ppMHFmxcnlNUILL81bTEj/788Y99m+fMeLJ7uzBzbhJiXEmJ/3H7XweiTul0ulqskl6vj068Fp14bdG21QPCu80eMz20ZSA70bQs/WxWUan6fsufKw9s0+q0YvLDxhP7t5469OToaY+Nulsqvf2DJ+fjr7y/YmFcRoqYFdDqtPvOnzxwIeKegWP+N/mB+rhd1pCiE6/NX/vrhfhYkeVLysuW7t247tie16c+Mr7X4Nq96UuLPz15JcqEW6HX66+nJ19PT1688+8ugSGPjJg0MLx73RdbUl728461aw7vKBeXV6unUqtjUxNjUxM3C4Lhu5V9n/zKJSJAIGwuQvwDgv3aiLnujLx6Masgz9PZtRbvotFqRUYLG6XV6G79RS62vFL1w5Y/Vx3cfuv30LVwIT529vcfDurQ/Z0ZT3o4uTbYLthwYt9Hf/5YzVebtxrdrf9XG5YVlBTVWHLzyQPPT5hZu6ui9Lzsi4lXxZTs1jbUzDuylpSXvb9y4e6zx2vx2vjM1Me/fe/x0VOfGntPw/QpqkWTqF5+SdHnf/++LfKwXq+v+9J0ev3BqMhDF0+P7NL3jWmPNlg/UsvaicZqAmezlJzMlxZ/GpuaaOynww9bV0VcvbjgiTfsrG1u+uuP29b8tH2Nzsh2q9Pr/zy4LTrp2nez37LQ+zw6nW7xzr9/2v6XmGh9k+Ly0jnLv7uSmlCXbwPrydnrMc9dj+kT0um9e5/ycfWo9XKOx5yfs/xb8V8MAWgwDCpjqSaLuyOn0+u3nz5cu7c4FnNWTHoxRJ1brwlu63z8lWkf/2/5vs0muX6qcjAqcurH/zt0MbJhKv/XXeve++MH8Zf+hgt6K4XibnEj0BaUFu87f7J267br7DGxTajPMHNu4TmF+Q99Pad2QaKq8f+0/a85y7+rxcVZwzSJ6pv05LkvbD11yCRp8Mb33Xnm6OR5L+6/EMFOrKMmcDa7np4868s3jU2DVU7FXpz9w4dlqoqq32h12jeXfLNo22pdbdvthfjYpxfONcnto4b/duDFxZ8u3LqqLm11+b7NX29YZp4beDzm/IxPXz1x5ULtXr7++N6nF80lDQIEQpjSXT0GWimUYkpujThUu7fYEiG+v+hwcQs8+Og37ybnZNRHhRSUFr/w0/zVh3bUd83/fXT3t5tW1O619wwcLfKZqHXH9tTuLUTe1LWzthnRpY/5psGigoe+nnM1LbHui9oScfD9FQvNtknc1u97Nrzw8/x8cV/H1OZgKSl6afFnv+1ez06syypZ+tksOSfj0QXv5hUX1mUhF+JjP1i5qOrrhneWf78t8nAdVyw68dq81T9b1idySXnZYwveOxhlghi/ZM/GunyHUq8KSoufW/Tx8cvnjX3hoYuRH65cVLt+7wAIhLgjBxu74Z17iyl5JTXhWlqSscsvU1UciDolpmSgj7+YsRBWHtj69rJvTftV+k10ev3HaxYv37e5/t7iXNyVucZfqVTd5PFydhvaqaeYl0TEXqzFtWZablZ04jUxJcd06y/yC4WGV66qeHbRPBNeam86eeDHbWvMs0nc6psNy7/ZsNy0NwZvuwILNv6xYOMf7MRaaAJns7KK8ud//MQkXzrsOH1kS8RBQRC+27xy66lDJlm9zScPHLl0xlI+jstVFc8smiuyr74Yc1f/XFJeZp4bW6lRv/zL50Yd2gWlxe8s/15Xz+c0AATCZkrkfTlBELZGGv0hvefcCZEDJIhZjY0n9n/29+8NUy1frl+6PfJIfSy5pLzsjSVf1+I7zhs/Bu8dNFbk9fr6Y3uNfaOdovuLTjLj/qKRV6NFDscq3k/b10RejTbPJnGj33at/33Phgar6t92r1+yZ2Mz34nGahpns9PXLokc8UWMbzet2HvuhGnvOX+5bqneQiJE5NXoc3FXTLjAgpKiX3evM9vtLa0of3PJN+L3zq+71hWUFnPNBhAIUS+6twtr5ekrpuT2U0aPS7FN3Be9SrliXM9B1Ze5lHT9oz9/bLCPdr1e/96KH0x4rVPl7PWY9LzsOi6kW9tQkUN4bzyxz9hnUXaL6y8a6OPfoXW7ZnWw6PT6Ocu+rd0gkPXdJKqcuHLhu80rGrhmFmxcfir2YnPeiUZpMmcz08osyH351y9MWy1xGSlHoi3mJqHJ/XV4lzk/SBmVcFVk32CVurIWX24CaGCMMmrZJvUZKqbTV3p+zulrl8SP3p5TVHAyVtQA1kM79ap+OLiKStWrv31pVN+q8FbtRnfr17VtqI+Lu6OtfUl5aVpe9vHL59cf2yuym4pKXfnG71//+fpn5jKJ2X+vk+4dPFbMA1E5RQWHLp4e0rGnyDdJzc2KTrouqtnUYSYSy5Wen/PLrnUNNu+iUU1CEITCspK3lixo+F5VOr3+jaXfbJzzrbGzjTfDncjZrPrsavJlrj+xb0B4t+b54V5cXrrv/Mm7egysy0KUckWAt1+QX+sgvzZtfVo62dnbW9vaW9vY29jp9LrySlVpeVlKbmZiVlpE7MUTly8UlZWIX/jiHWvFrN7JKxeKy0vFLNBGaTWqa79ewR0Dffy9nN1slNZymbS4vKyorLS4rCSzMC82JeFKSvyV1IS0vGw9HVABAqE5+2Dloqon7OtizownpvUfVWOxib2HfL/5TzH3kbZFHhYfCLdHHhbZC67G/qK/7Pw7JSdT5Pt6Ort+MPOZviGdb/yls72js71jaMvAB4ZNWLJn4w9b/hTzSXAlNWHN4V33DhpjFpdK/+0hOLb7gK/XLysU8dH797E94gPhzjNHRR3zMlmNN3XNilQqHRzefVS3fsF+AZ7Ornq9Prsw/3JK3K6zxw9cOGXUTdTlezfNHHyXOYxor7+l0+jCLatyiwuMWkgbrxZjug/oF9rZy9nN2d6xsLQksyD3WMy5bacOGXVPKacw/8fta+p1sPumsRM5mzWwI9GnKypV1kqr5nk5sefs8doFQhul1cDw7qO69u0f1s1Kcafpi2RKucLJ1t7XzbNn+w7T+o9SqSvXHdvz/ZY/RT6+GJ+ZGnk1usbritPXLolZWp+QTp88+KKLveNNv3e2czAc7GGCMPTfT8Pc4oIj0WcPR58+FnOutKKcK0+AQNjcuTk4Dwrvtk/ECPK7zhx7Y9qjIqe2E9kVxM/dq2f78GoKZBXkLd27SeS2BPm1+fm596q5zlPI5I+PutvPzevNpaKeXvhx2+pJfYba1PPFRHirdoPCu/UM6ujp5OLm6KzX6wvLSq6lJV1IiN13/uRtx3O3Uiin9B0u5lGxo5fOZhbkejm7iVmTXeL6iw4M69Zgc9DVXaCP/0ezngv771zqdtY2rb18R3frfynp+pzl311PTxa5tPJK1aqD22ePnW5uTSIpO2PNkZ3i38JKoXx23L33Dxl347Tg7o7O7o7OYS0DHx05ZcX+Ld9tXim+d+WfB7fdN2isr5snO7F5ns1aenhP7jO8f1hXbxc3K4UysyD36KVzv+z6O6cwv9bLdLF3nNR76PAuvX1dPe1tbHMK849fPv/LrnVpuVkil6BSq8/Hx/YK6mBxH829gzqO7t6/U5sgDycXmVSWkZ9z4MKpNYd3pOfniF9I5LVLer3eqBk4W3p4Pz562qiufWsxZpiVQnnvoLG9gzs9/u372YV5Yl6y++zxGgNhXEaqmG9Pvn78dfHN283BeWLvIRN7D9FotZHXotcf27vv/MlKjZprQoBA2HxN6TtcTCAsLi89fPH0MBEDkyZkpl0S1/Nwcp9h1X9WrTywVeQ52tPZdeHTc8R86z+me/+Y5Lile2seCaOgtHjTif33DBxdTzXf1rfla3c/cuvFirXSysvZrV9ol6fG3hObmvjrrnUSyc0P694zaMzSfZtqvA2r0+k2HN/35JhpNa5MSk6myDE8Jpn39IM3aufb6veXPnKwsbtTgdCWgUtemvvwN++IH0d33bE9T4yZJq2fWc5r3SRW7N8ifmQahUy+4Mk3+gR3ulMBqUQya+j4QB//5378WOTUiBqtduXBbfVxk9DidmIzPJvNHHzXi5Nm3fh1YUsPn5aDfMZ07z/rizeTstNrscwB4d3m3v+s8w03fHzdPO/uN2JM9wGPffueyMGQBUE4H3/FsgKhl7Pbe/c91S+0y42/DPD2C/D2u2fg6PdW/CB+SomispL4zNQAbz8xhf3dve/qMWh8z0E3fklUC228Wnw069nZ338oprCYkWDFZMuhHXvV7ssOuUzWO6hj76COBaXFm08eONhQcxEDTQ+Dyli8fqFdRN5B2iruvt/WUwdFNR2pdGLvIdUUUGs1f4ueTO+VKQ+5OzqLLDx77HQnW3sxJVcd2l5P1T60Y89Vr39e45VK+xatPn34pZvujQiC4OPiPrhDDzFvtP74XjHPlYm8Peju6Nw/rItFNGw7a5uFT8+pJkgYONra//DU27ZW1iIXm1mQG3n1olk1iYpK1cYT+8S/0Vv3PF5NGqzSN6Tz61MfFb/Y9cf3mvwrdovbic3wbPbAsAmvTX3ktp1HnO0cPrj/mVoss1dQhwVPvO58S/c/QRBsraw/e/h/4p+HjMtIFiyHt4v7spc/vikN3ng4zH/opc4BweIXKL7v9zv3zp7Ye0gd06BBn+BO7Vu0ElMyJSezxnksyysralyOQ50fYHa2c5g1dPwvz3/ANSFAIGyuu7CmYFbl8MXTYp7tFtlfdEBYVw8n12oKHI85J/IJ9UAf/1Fd+4nfZFsra5G3ueIyUupjgL7BHXp88dgrClmdbrDfJ27+ifS87BMiZgEW+QDh+J6DzXxoiipPjJ7m6ewq8iLsoeGTxC/50MXTZtUkjlw6K344wbCWgZNF3+Od2n9kkF8bkYVLystOXr7QnHdiMzybdWoT9NKkB6op0DUwxNvF3ahlOtnaf/HoK9WcZ/zcvUROxyoIQlJWumAhFDL5omfeqb665DLZm9MfE7/Mxtr83iK+cjK4nBJffQErRc23/s7GXeZaDiAQoq5q7LppUKlR13gf6VzcFZGjJtzdd0T1BfaePyly/UUG2huJ70R04MIp09a2s73j+zOfrnus6tE+vK1vSzEl/z66u/oCyTkZNX4qG1hKf1EHG7v7Bo8VX37W0PHin5k5YerYU8cmsV9El+8qT429R/wzRVKJZLaI/sb/vyZRp5rtTmyeZ7MXJt5fY8/bTm2CjFrmIyOnONZ0z7N/WFeRS8spKrCUD+IHh08U070z2K+Nj6uHyGUaO9CUqXg6uYosmVhTZHUR0Xc68mr0b7vWCwAIhKgLXzfPXu1FXVJsrWl2wW3iprD3cHIdUNMn+plrMSLXv1+I0Z0YRU7lJwjCmbgY09b2SxNnudyuK1QtiJyk/kDUqeq75YjsL9o5IKi1l69FNOmhnXqKHADJwNbKeoDoS8xr6UmmneCrjk3inOhvx51s7fv8d9TKGvUP62pnbSOy8NnrMc12JzbDs1mwX5tubUNrLCbyGTYDpVwxrf/IGou1920lcoEFpUUWccqyUVo9OnKKyMIhou/b55c0zuZbK8V+NZNVmFt9AWdx58YFm/6Y8emrqw5tT8xK46IOaHgMKtNETOk3/MSVmr8yP3M9Jj0/x+cOfVo0Wu1OcdGixmcVCstKRA5FYGtlHeDjb+z2OtmLHXT+YsJVE9azo6392B4DTLW0cT0GLtj4R41d0TRa7aaTBx4aPvFOBUTuNQsaTkb8ZBtVBnfosefcCTEl9Xr91dTEjm3am0OTKCgpEj+TwcAO3eUy4+5DKuWK/qFdRfYoTshMLa0oFx8gm8xOrF5TPZuJGWNMEASjuoz2Cu4opv34e3iLXKBKbRlDRw7r3Fv8Q7Deou8Q1v2x3rziwssp8VfTElNyMtPzc3KLCorKSorLSlUatVqjMWrGl9svv6iGZwiD/dvsOH1EzKJikuMMQ6PZ29i29mzRytOntadva68WrTx9/D18xFcvAAJh8zW0Uy9ne8eCmr5N1Ov1208dfmTk5Nv+9VjM2QIR30dKJJIan2KKF/2sS5mqostzU+uvZvJLigpKi001a9ldPQYYddOjetZKq0l9hi4TMZb9umN77hQIk7IzrojoL2qY89dS2nOwf4CxLxE5CsI/7TMz1VRZoo5NIi4zVXzhEOOrRRCEYL82IgOhTq9PyEq7dQykJr8Tm+fZrG+IqOfEnOzsjVimuGfP7KyNGERErdXU8YHtBjBcXLo2EL8HaxcI9Xr92bjLu84cO3nlQn08RX+jGm/U9w7qaOwyS8rLLiZevZj4n68/PJ1d2/m2CmrRukOb9p3atHdzcObCDyAQ4mYKmXxcj4F/7N9SY8mtkYfuFAi3RIjqL9qzfbifu1f1ZVJFzzTVADLyc0x1CdUnuLNp123GwDF/7Ntc4ziiiVlpd5oCeJe4a/2RXftayjesdtY2PkaOYyEIQmsvP6lUKnLyhixxs2w1QJNIz8sWX7iduIdO6/KqjLxskwRCy9qJzfNsFuAt6mZmjYPE3kjkc9FSicRKoRB590+n0wtmPxJWqDFHjfhTsZghpm8Kz+uP7V2+b1NSdkbDbHiNkTXYr42Xs1tmQW4d3yirIC+rIO/opbNVLa1fSJeRXfuEt2rHFSBQdzxD2HTc3W+EmGLX0pKupCbc+vsyVcUBcUNKTOk73Hyu1cTILjDZyoS2DDDturVw8xwY3l1MyXV3GPV+V5PrLyp+xIUbWSkULnZiH+TLLco3kyZh1JHi7VKbmvF2da+n9WkyO7EZns28nN1ExhKjpjgPFN1j9tbZWS2Xs52DyMmfalGl4kVejb573kvzVv/cYGlQEARNTZ1OJRLJE6NNf9v8WlrS0r0bZ37+xsSPnltzeKdaq+EiEKgL7hCa2Hv3PSUmL9WHAG+/jm3aX4iPrbHk1ohDQZNb3/TLPedOqNSVYj75hnbqVWOxMlWF+ewUUw0+4WLv6CF67DXx7h08VkwU33Pu+BvTHr1p+L6k7PTbxvubtPTw6RoYYikHkZ1VLZ9hs7O2zi0WVdJU7bPuTcKoNbGztq7v+jRVzVjQTmy2ZzORJWWip7aTSCSu9k4iC6s1TecK3tiTgLFPAovxx/4tX65fKvLuegOb3HfY8v2bEzLrZbSYhMy0eat/XrJnwzszZvcJ6SQAqBXuEDYpIrPo9tOHb+2Isu2UqP6i43oOEvPElKqy0nyqxVSXUK4OTvWxer2DOooZx0+lVt86SOyO06L6i07qM9SCmnGtu7baig4hphqpou5NwqgjpXYpy9aYQWIqTHSwWNBObJ5nM/FDB4kPhHbWNiLnRKnUqOs+nIn5MHYcJrmpH4lcvm/z53//bp5pUBAEmVT23ey3TDU6922l5mY9tfCjtUd2cR0IEAghjO7WX8wnU1ZBXuTVizf+Jqeo4GRslAkzp17Qm0+1mOrKw8HGtp7WUOT8E38fvbnX6O6zNfcXlUqlE3oNtqR2LKnl6xq+zdW9SZjVkSIIgiCRNLed2DzPZjZK0z9RLP4LC70Z7uY6sLe2bZCD4/Yir0Z/tX6pmVdRSw+fhU/PqdeRYPR6/bzVP4scphgAgbApEz+S5Nb/jh+zPfKwmC8XO7ZpL/IREWulVdOrXjvr+gqE43sNthcRLa6mJd448FpiVlpsamKNr+oX0rk+errWn7KKWvbQK1eViyxppVCYSZMw6kgpFb2B/61PI15lbaKnmyxoJzbPs5lEKjH5MqXSZnpFYWxlmrCitDrtR6t+1FlCwg5tGbjmzS/rdbBrnV7/7h/fF9Y0kxOAW/EMYVMzpe/wO40+cqPd546/dc8TVVdU2yIPi1y4yNVoklMG1d/ljo3SalLvoWIGif376J6qQdV2iu0vOsyy6rl2sUcQhFLRIcRUt0fq3iSMOlJKKyrcHOq3Pk115FrQTmyeZzM0Ddsjjxj1bJ5MKusb0mlQh+7tfFv7e3jZWdnc9vuOv47snLvqZ5Ovrbuj82eP/O/hEZOW7t2499zJus+yeLsTSPnvu9a/OGkWbQMw7nqGKmhiOrRu18635rm8SivKD178ZyCThMy0S0nXa3yJnbWN+O/2PC3qlpQ5mDFojFREb70dp49UDXGxU0R/UWd7x8EdelhWVWTk59TiVSq1Or+0SGRhdycXM9lYo46UjPzs2tRnXk49rU8z2YmczWC2xHz/W6Vb29B1b3/z/VNvT+s/qnNAkJuD853uftfrHccQ/4D5D72075NfP5r13IgufUw1jUqV1Yd3aLRa2gZgFO4QNkGT+w77bO1vNRbbGnFoZJe+giBsPXVQzGJHd+sv/ptyX9GDzoe1arvy1U/Za/7u3v3Cuh6+eLr6YmWqiu2Rh+/uNyI+M/VaWlKNix3XY2B9jGhXr0rKy9Lzc4ydxS4hM0X8mArmc4lv1PQMV9OSerbvYOxbXBXRTqp412q6iKa9EzmbwTyVVpSfjbsssnDP9h0WPjNHIW48m+Ly0vpeeQcbuwm9Bk/oNViv18dnpl5Kun4lNSE+IyUxKz0tL6suia5MVXEhIdaCBtYGCISoF+N6Dvpmw/IaO2McuXSmoLTY2c5BdH9RI3oethExbKbB9fRknV4vlUjYcfcNGltjIBQEYd2xvXf3GyF6+sGhllgVV1Lijc0SYh6n/P/26dXCTLY0wJg1iUmOq8VbXE6JF1lSIpG09vRlJ3I2g0WISrwq8gsUqUTywcynFaJHN80vKWqwrZBIJAHefgHefuOEQYbf6PT6zILc1JzMpOx0Q1aMSog1alThiCtRBELAKHQZbYKcbO3FTBWo0Wp3nTl2Lu5KSk5mjYXb+baqenRNDGc7B393bzElKypV14y5g9GE9Qnu1Nqr5svxi4lXY1MTd56p+QHCsJaBYvoPm6H95yOMfYmYuRyrrj/a+rY0ky11tnds4eYpsvDhi6eNHWSyUqM+cumM+Ihl7AD6zWEncjaDeUoU/fRg54BgX9HnGUEQLiZea8wLU4nEx8W9e7uwKX2Hvzz5wV9f+PDgp0s/mvWcp7PYTgFJ2ek0D4BACLGjv2w9dWhbpKjpB+/uN9zYdegSGCyy5HZxtyibPIlEMmOgqPknvlq/9Hp6co3FLG44mSr7LkQYNd5AeaXqyKWzIgsH+vib1TAhXUR/k11QWnws5rxRCz8SfaZU9CijnQOC2YmczWApcosLRJYUf5dbEITSivKohFiz2lIbpdWEXoOXvfyJvbiZfgpKi2keAIEQQs/24X7uXjUWOx9/ZUtEzQ8QWikUd/UYaOw6DBFxl9JgU8QBU822bOkm9Bos5hbN8cvnxey1Md37W2g9FJWVrDq4XXz55Xs3iZ9RvU9wJ7PaWKNG/flp+xq96AEfdHr9T9v/MuKY7diDncjZDJZCfEsT31lUEIS/j+42z0FZfFzcR4sb2Y5ACBAIIQiCIJFIxNwd0uv1Yu4eDOvU29HW3th16BfSRWT3s5zC/J+2rTFtDaTlZn206qeDUZGWtePsrG0m9BpikkUN69TbwcbOctvwTzv+yi7ME1MysyD39z0bxC95YHg3s9rS/mFdbUTPdBeVcHXjif0iC687tkf8A4T2Nra9TZ2ymsxO5GwGMySTiL2ESxc9QHFxeenSvRvNdpNFjnolfmwqAATCJm5S7yGmmjfv7n4javEqK4VC/LyFy/Zt3n8hwiRreyE+9s0l34z74Nm1R3bVxzRH9e2+wWMlphiUwnL7ixqUlJc9s3BeSXlZjZcvTy+cWzUVR428nN26tws3qy21UVpN6G3EtwDzVv8cERtVY7Hjl8/PX/OL+MVO7jNMKVewEzmbwVI42Ir9yi/yarTI24nvLv8+p6jAhCsZm5r49MK5B6MidaaYyyIlJ0NMMRM+Cw00E4wyamIfrFz0wcpFplpaaMvAP1/7rHav9XBy7R/a9dDFun6p3NLDu1vb0Nq9dubgu/48uE1M5xOtTvvqr19+cP8zteibapBfUrQ98vCmkwdqNxKj+Wjp4dM3pPNR0Q9T3Zavm2fP9uGWfjRdSU146Os5H97/TGjLwNsWuJR0/Z0/vjdqGI/JfYeZ4SCQ9w8Z99eRXSK/1a7UqJ/78ZPnJ8y8d9DY226LTq//8+C2bzetUGs1IldAJpXdO2gsO5GzGSyImAdDDEoryhfvWPv8hJnVlNHp9fP/+mWfib7LqKLX645eOnv00lkfV49p/UeO7THQ2MGHq2Tk5+w+e1xUzbh50TwAAiH+MaXvsLoHwsl9htf6hpWPq8f9Q8Yt2SOq/4laq3lr6YJdZ449M+7e9i3Ejo0Zl5FyLObcwajI09cuGTsAo9m6d9DYOgbCib2GSJrE2PdX0xLv/+LNwR17jO7aL9i/jbujiyAIOUX5l5Pjd545uv/CKaN2uo3Sqp5iT92/BZjab8SawztFlq+oVH229re1R3aN6T6gX2gXLydXJ3uHorKSrIK8YzHntp46JGbMoRvNGDi6hTGDEDbDncjZDObmTl+y3NZvu9c72znMGjr+th8N6XnZ89YsFjPvUa2l52V/u2nFt5tWBPr4DwjrOiCsW+eAYPHT5MYkx72x5GuRQ2S192tN8wAIhPjHwPBu7k4uOYX5tV6CTCozqjPbrZ4cM33n6aPp+Tkiyx+IOnUg6lRYq7YDwrqGtQxs4+3nYGPnYGOr1wsqdWVhaXFWYX5aXlZcenJsWuL5+NiCBpwuqcH0D+3S0sOn1gNnSySSib2HNJna0Oq0e8+d2HvuRN0XNWvYBGc7B/PczGfG3bvn3Im84kLxL4nLSPlhy58/bPmzjm/t7uj81F33sBM5m8Gy+Lt7+7t7J4vrRanX679cv3TH6SN39xvRtW2ol7ObXCbLLS68lpq49/zJbZGHjJrory6upydfT09esmejlULRxssv0Me/rU/LQB9/N0cne2s7e2sbOxtbK4WyUl1ZVFaalpcVnXT9UFTkydgo8eNpmdvIYQCBEI1JJpVN6DX4t13ra72EQeHd3B2d67IOtlbWnz/6ykNfv23UqGXRideiG3UepMYlkUhmDBrz2drfavfyXu07+Ih78r5Z8XFxf3TEZLNdPWc7h3kPPP/0wrl6UzxpI55UIpn34AuWMv5Q4+5EzmYwN+N6Dlq0bbURrTHpenTSdTNZeZVafTklXvzAVyKFt2oXYMw0GwAEBpVp8qb0HV6XroPix1GoRofW7ebMeJJ9YZRJvYfWepo1Sx9Opp5iz0eznrMWPZhno+gb0vmZcfc28Js+N35m76CO7ETOZrBEMwaOtjH1ESGVSmv9+Ks5eHz03TQMgECI//B3r/2QMJ7Orv1Cu5hkNSb3GfbGtEfZHeLZWduM7zW4Fi90sLEbKnrONPPUrW1osF8b0y7zyTHTe1jCKDuPj7p71tDxDfZ2Dwyb8MjIyexEzmawUM72jrPHmri/97Pj7u0SGGyhFTK4Qw+jZnYFQCBsLmp9l29S76GmmrhCEIR7B4395KEXrRQK9oj4GqvF3d2xPQZYeiXbWtv88PQc8QPo1Wh8r8Gzx063lM1/ZcpDz46/r77HBJJIJM+Mu/flyQ+yEzmbwaI9MHR8r6AOJjzQHjHjrvXVa+PV4qNZz9IkAAIhbmN45z61mFZeIpFMNnXPw7HdByx5aR6d+8V/ttWiL9+k3kObwLa7OzovfWleO99WdV/UXT0GfjDzacva/MdH3f3VY6/W39ApTrb2Xzz6yhOjp7ITOZvB4i/jpNIvHn0lyBQ35Id17v3BzKctdITqIL82v7zwYS2udgAQCJsFK4Xirh4DjH1V76COvvUwDH1oy8A1b345e+x0G/N+mstMGDu8fvsWrYwaiNysM6GTy5KX5g7v3Lv2ZzeJ5Ikx0+Y98LxMKrO4zR/aqde6Od+M7tbf5BdnI7r0WTdnQV0qlp3I2QxmxdHW/tcXPhjasWddFjJr6PgvHn3FEs+WUolkxsAxy1/+pI5j4AHNGaOMNgtT+o748+B2I18yvJ5WRiGTPzX2nhkDxyzbu2nd8b0mH2ldKVd0CgjqFdSxV/sO4a3aWvSOGxDezc/dKyUnU2T5JjacjL2N7ZePvbrxxP5vN/2RU1Rg1Gtbe/m+M2N293Zhlrv5bg7Onz780kPDJ/60/a+DFyNFTltfzTVTv7CuT42ZHtawB0XT3omczWAmHGzsvn7i9eX7Nn+3eaVKXWnUa72c3d6+54lBHbpb3FZLJJIhHXo8OXa6yZ9YBgiEaILat2gV1qqt+KHPne0dh3TqWa+r5GLv+MLE+58eN+NgVOSec8ePX75Q62spqUTi7+ET5Nc6xC8grFXbzgFBVgpl09hxhi8+v1i3ROS1qUUPDXcnE3sPGdGlz5rDO9ce2SVmxq1AH//7Bt81uc9QS/yq+1Yh/gHfPPF6ZkHu5pMHDkSdik68pjNmXgqJRBLiHzAovPvE3kMacTKSpr0TOZvBTMwaOn5cz0Er9m9ZdWhHcXlpjeV93TxnDr5rSt/htR7UukZBfm22f7DoSmrC1dTEK6kJV9OSUnMzjZq45TaHiVQa4h8wpGPPu7oPqI+uTEAzJGngOa+A29Lr9VfTki6nxMemJiRnZ2QX5mUX5ZepKirVarVWo5TLrRVW1kora6WVnbWNp5Ort4u7l4ubt4t7CzfPdr6t6u/DrNEVl5eOePvx8kpVjSVHdOnzxaOvmO2GHL109umFc8WUHBDe7fvZb922kcQkx524fOFS8vWEzLTswrwyVYVWp7OxsnJzcA7w9uvQul2/0C5N+6vigpKiqISrMclx1zNSMvJzsgrzSsrLVGpVpUajkMmtFEp7axtPZzcvF7cAb78Q/4AOrdu5OTib1ZHe5HciZzM0OpVafSH+SsTVi+fjLmcX5heUFheVlcikUlsrGzdH5wAvvyC/1oYDreGfGNTpdBn5Ock5mSk5GRn5OXnFhXklRfklRfklhaUVFWqNulKjrtSotTqdXCpTyOV21rZOdvYeji6+bp6tPH2C/NqEtQy0lKlTAQIhANN4a+mCracO1Vjsh6ff7h/atQkHQgAAAJgcg8oA5u56enKNZTydXfsGd6auAAAAQCAEmo74zNTLKfE1FpvQa4gJJ40EAAAAgRBA41t9aEeNZepj0kgAAAAQCAE0puvpyX8f3V1jsX4hXfzcvaguAAAAEAiBJiIpO+OFn+ZXatQ1lpw1bDzVBQAAgFpgHkLAXOj1+gp1ZW5RwfX05EPRpzef3K9S15wGw1oG9g7qSO0BAACAQAhYmC7PT9PpdHVZwnPjZ1KNAAAAqB26jAIWbEB4tz4hnagHAAAAEAiB5sXO2uataY9RDwAAACAQAs3OW9Mf93XzpB4AAABAIASal4eHTxrXcxD1AAAAAAIh0LzMGjr+xUmzqAcAAADUEaOMApbEzcH59WmPjOraj6oAAAAAgRBoLjycXCf1HvLAsAmOtvbUBgAAAAiEQJOlkMntbWwdbe393b3DWgV2DgjuFdRBJpVRMwAAADAhiV6vpxYAAAAAoBliUBkAAAAAIBACAAAAAAiEAAAAAAACIQAAAACAQAgAAAAAIBACAAAAAAiEAAAAAAACIQAAAACAQAgAAAAAIBACAAAAAMyRnCoA6u7opbNPL5wrpuSA8G7fz36LGqPCAQAAzAF3CAEAAACAQAgAAAAAIBACAAAAAAiEAAAAAICmiUFlAJhGl+en6XQ6MSXPf/831QUAAGAOuEMIAAAAAARCAAAAAACBEAAAAABAIAQAAAAAEAgBAAAAAARCAAAAAIClY9oJAJanX2gX5q4AAACoO+4QAgAAAACBEAAAAABAIAQAAAAANHk8Q1gbOYX5yTkZyTmZablZucUFecWF+SVFecWFZaqKSo26UqOuVKu1Oq1cJlfI5TZW1q72ji72jr6unq28fNv6tOzYpr2Trb0lbniZqiI68VpMclxCVlpqTmZOcUFBaXFZRblao9HotAqZXKlQWMmV1kqls72jm4Ozq4Ojm4NzCzfPlh4+/h7eXs5uEomkntatoLT4YuLVmOT4uPTkjPyczILc0ory8kqVWqNWyBXWCqWdja2nk6uXs1ugj3+If5vwVu1cHZxozGhuzSyzIPdYzLmz12PiMlLS87JLKsorNWprhdLZ3rGFm2eIf0D3tmF9Qjop5Qp2NwAAzYFEr9dTC9UrrSiPTU24nBJ/OTk+JiU+MSutolJVp0qXSAK8/YZ27Dmia9+gFq3NvwaKykp2nD6688zRc3GXNVptrZdjpVC08vQN8msT1KJ1kF/r9i1aO9s51HHdsgvzNp08cDAqMiohVmdMY5ZIJKEtAweHd5/Qe4i3i3sdV+PopbNPL5wrpuSA8G7fz35LTMlHF7wbeTVaTMmvn3h9aMee4tdW/JKXvDS3S2DIrb/v9+qskvKyBmh7c2Y8Ma3/qIap8CbfzPZdiFh1cFtE7MUaT/v2NrZ39x3x0PCJfGkCAECTxx3Cmr20+NOTV6JMuEC9Xn89Pfl6evLinX93CQx5ZMSkgeHdzXPbS8rLft6xds3hHeV1y8AGKrU6NjUxNjVxsyAIguDm4Lzvk19rvbQrKfE/bv/rQNQpnU5Xu70QnXgtOvHaom2rB4R3mz1memjLQFo7mmQzi068Nn/trxfiY8Uf+Ev3blx3bM/rUx8Z32swzQAAAAIh6svZ6zHPXY/pE9LpvXuf8nH1MKt1Ox5zfs7yb3OKCsyt0vJLij7/+/dtkYdNcn9bp9cfjIo8dPH0yC5935j2KLdE0JSamU6nW7zz75+2/6XVGX1vv7i8dM7y766kJrwy5SHaAwAATRWDyphL9Jrx6asnrlwwn1Vaf3zv04vmmmEaPBgVOXnuC1tPHTJtb2e9Xr/zzNHJ817cfyGCBomm0czKK1UvLv504dZVtUiDVZbv2/z1hmU0CQAACISoXwWlxc8t+vj45fPmsDKHLkZ+uHJR7frI1avf92x44ef5+SVF9bUXSopeWvzZb7vXW1bjkXD80MxuUVJe9tiC9w5GRdZ9UUv2bNx99jgNAwAAAiHqV6VG/fIvnyfnZDR6NH1n+fc68xtt6JsNy7/ZsLy+h0HS6/ULNv6xYOMfNMjmqWk0s3JVxTOL5l5MvGqqBc5d/XPDDCMEAAAIhM1aaUX5m0u+adyhX3/dta6gtNjcaua3Xet/37Oh4d5u9/olezZaSrOpv8k8mpsm08wir0afi7tiwgUWlBT9unsdLQQAAAIh6l1UwtVtkYcb691V6sr1x/aaW52cuHLhu80rGvhNF2xcfir2omUEQjqN0szq31+Hd5lktGEAAGBWGGW0lpRyRYC3X5Bf6yC/Nm19WjrZ2dtb29pb29jb2On0uvJKVWl5WUpuZmJWWkTsxROXLxSVlYhf+OIda+/qMbBRtuvklQvF5aViStoorUZ17dcruGOgj7+Xs5uN0loukxaXlxWVlRaXlWQW5sWmJFxJib+SmpCWl12Xe56FZSVvLVnQ8F1YdXr9G0u/2TjnW3sbW3MPhOTBOqOZ1ai4vHTf+ZONdWoCAAAEQrNgo7QaGN59VNe+/cO6WSkUdyglU8oVTrb2vm6ePdt3mNZ/lEpdue7Ynu+3/CnyIZz4zNTIq9Hd24U1/AaevnZJTLE+IZ0+efBFF3vHm37vbOdgmGs+TBCqpkrPLS44En32cPTpYzHnSivKjV2lhVtW5RYXGPWSNl4txnQf0C+0s5ezm7O9Y2FpSWZB7rGYc9tOHYrLSBG/nJzC/B+3rzH/MfclEm711xXNTIw9Z48TCAEAIBA2Uy09vB8fPW1U175WCqWxr7VSKO8dNLZ3cKfHv30/uzBPzEt2nz3eKIEwLiO1xjKezq5fP/66jdJK5DLdHJwn9h4ysfcQjVYbeS16/bG9+86frNSoxbw2KTtjzZGdRlX1s+PuvX/IOKn0/zOSu6Ozu6NzWMvAR0dOWbF/y3ebV6rUlSIX+OfBbfcNGuvr5mnegbCh3/Ho58tv/WWX56eJHJn2/Pd/m1UFNodm1juo4+ju/Tu1CfJwcpFJZRn5OQcunFpzeEd6fo74hUReu6TX63lmFQAAAmHz4u/ufVePQeN7Drrx4q8W2ni1+GjWs7O//1BM4SOXzjTKxorJq0M79hKfBv/T2mSy3kEdewd1LCgt3nzywMGLNQ+Iv2L/FvGzXyhk8gVPvtEnuNOdCkglkllDxwf6+D/348caraiZ2TRa7cqD28z87o2UO4R107SbmZez23v3PdUvtMuNvwzw9gvw9rtn4Oj3VvwgfkqJorKS+MzUAG8/2gwAAE0G15E1e+fe2RN7D6ljGjToE9ypfYtWYkqm5GTmFRc2/MaWV1bUWMahzg87Ods5zBo6/pfnP6i+WEWlauOJfeIX+9Y9j1dzmV6lb0jn16c+Kn6x64/vFXk/s7Fwx6YumnYz83ZxX/byxzelwSp21jbzH3qpc0Cw+AUa1RsWAAAQCHGz3iIuJQ0up8Q3/OpZKWq+9Xc27nLDrMyRS2fFj2oY1jJwcp9hIgtP7T8yyK+NyMIl5WUnL18w68OYO4Q0s9tRyOSLnnnH28W9mjJymezN6Y+JX2ZSVjptBgAAAiFqz9PJVWTJxMa48HKxc6ixTOTV6N92rW+Aldl/IUJ84afG3iP+RplUIpk9ZpoRaxJ1yrwDIXcIaWa38eDwiWK6dwb7tfFx9RC5TGOH3gEAAARC/Ie1UuyYNFmFuQ2/es63DBx6Wws2/THj01dXHdqemJVWfytzTvStSCdb+z4hnY1aeP+wrnbWNiILn70eY86Nii6jNLNb2SitHh05RWThENF3MvNLimgzAAA0JQwqU3t5xYWXU+KvpiWm5GSm5+fkFhUUlZUUl5WqNGq1RqPVaeu6/KJGeIYw2L/NjtNHxJSMSY6LSY4TBMHexra1Z4tWnj6tPX1be7Vo5enj7+Fja2VdxzUpKClKyckUWXhgh+5ymcyo5Svliv6hXXeeOSqmcEJmamlFufgrewKhpWjCzWxY597iD0Nv0XcIzfx5WgAAQCCsX3q9/mzc5V1njp28cqG+B1cQ/1yTCfUO6mjsS0rKyy4mXr2YePXGX3o6u7bzbRXUonWHNu07tWnv5uBs7GLjMlPFFw7xD6hN+vVrI/JKXafXJ2SlhbUMJBA2MU24mQ3v3Ft8YWcRfcUJhAAAEAibNbVWs/7Y3uX7NiVlZzTMOzbKhVewXxsvZ7fMgrr2Vs0qyMsqyDt66azhn219W/YL6TKya5/wVu1ELiE9L1v827XzbVmLlTTqVRl52eYbCDk+a6sJN7NQY5Yj/l6iTq+n2QAAQCBsdiKvRn/454/1+rzcrTR17nRam2ghkTwxeupHq34y7WKvpSVdS0taundjay/fmYPHTe47TCGroe1liZgRsYq3i0ct1srb1d2IiGvM+sBSNNVm5mzn4OXsJr68lUJJYwAAoHliUJma/bF/y+Pfvd/AabARTe47rLWXbz0tPCEzbd7qnyd++NzxmPPVlyxTVYhfrJ11bR5ZtLMy4mEto9YHlqKpNjMP0aMZGxj7bCQAACAQNhfL923+/O/fdTpd89lkmVT23ey3XMQNN1o7qblZTy38aO2RXdWUUVVW1tM1dxVbY0bvqGiMRzpFMrYPX7Nqz9Vrqs3M2JFp5DJ6iwAAQCDELSKvRn+1fmkz3PCWHj4Ln55Ti5FgjMgwev281T/vOXfiziHHzB5VMuOBW4wNeKUV5RzdTbuZ2VvbGve2NAUAAAiEuIlWp/1o1Y/NdgSF0JaBa978clTXfvUYY/T6d//4vrCs5LZ/tVZaGZFwVLVJOGXG5CJrM37IytjHTUsqyjjAm3Yzk0iNi3hSKZ8FAAA0U3QTuqPtkUcSMo14blAmlfUN6TSoQ/d2vq39PbzsrGxue63515Gdc1f9bBE14O7o/Nkj/3t4xKSlezfuPXeyPkY9La0o/33X+hcnzbr1T0bNZFhaUeHmYPy7G3N9X/eZFeuPWm3ErtHr9XnFhRzgNDMAAAACYXXWHdsjvnC3tqHv3vuUmLFYLO6OY4h/wPyHXiouL91/4dShi5GnYi8WlBabcPmrD+94dvx9t45p4WnMqBgZ+dktPbyNfeuMvBzxhT2NHKWjIZWrjXjwLCk7vdyMn4dsYDQzAABAIMRtlFaUn427LLJwz/YdFj4zRyFuVIbi8lJLrBAHG7sJvQZP6DVYr9fHZ6ZeSrp+JTUhPiMlMSs9LS9Lo639DBllqooLCbFdA0Nu+r2PqxFD/F9NS+rZvoOxb301LUl8YW9XD3NuruILxyTHcYDTzAAAAAiE1YlKvCpyoA6pRPLBzKcVosfoyy8psuiakUgkAd5+Ad5+44RBht/o9PrMgtzUnMyk7HRDVoxKiFUZ04kx4krUrYEwwKtFfYecyynx4re6tadvA1e1Qi66URUb0aiqGcinGaKZAQAAAiFuI1H004OdA4J93TzFL/li4rUmVldSicTHxd3Hxb17uzDDb8orVbvPHv9u84qsAlGzbCdlp9/6S2d7xxZunqm5WWKWcPjiaa1OK5MaMZdapUZ95NIZkYXbeLUwdhz/urOSix1fJCU3U2TJ4vLSg1GR9fVlgQWOVUkzAwAABELcRm5xgdhrOG8/8YstrSiPSoht8rVno7Sa0Gtwj/bhUz9+qaS85gEt7/RQYpfAEJFX6gWlxcdizg8I6yp+JY9EnxHf07JzQHAjZBU7sQOYRIv+luHnHWvrY3Cgf84mMqlW3HinKnWlldmM2trMm1m9mjLvxevpyWJKLnlpbpdbugkAAIAGwFDjtyd+1A2FMRM6/310d10et7MsPi7uo8XNWnGnQDi4Qw/xb/fT9jV60SP26PT6n7b/JX7hQzr2aPgKdHN0FlnySmpCck6GmGIrD2ytvxVWyBUiS2YV5plPQ23mzQwAABAIcRsyidiaSc/PFlmyuLx06d6NzaoaRY6QcafHNfuHdbURPU1cVMLVjSf2iyy87tge8U922dvY9g7u1PC119LDR2RJvV7/yZpfqp8zMzU365mF8+r1+wgnW3uRJU9fu2Q+rbSZNzMAAEAgxG042NqJLBl5NVrk7cR3l3+fU1Rg5hsem5r49MK5B6MidaaYHyNFxG0rQRDu9NyUjdJqQu8h4t9u3uqfI2Kjaix2/PL5+Wt+Eb/YyX2GKUXf+zKhQB9/8YWPXjr7wYqFdxrL59DFyAe/eju7nu/LuTu6iCy5dM9G85n6opk3MwAAQCDEbfi5e4ksWVpRvnjH2urL6PT6j9cs3nchwvw3XK/XHb109vmfPhn73lO/7lqXnp9T60Vl5OfsPntcVG273bG27x8yTioV20orNernfvxkxYGtd0qzOr1+xYGtL/78qVqrEblMmVR276CxjbIvgv3bGPWg3YYT+6Z98r+VB7YmZKZVVKpKysviMlLWHdvz+LfvP/fjJ9n130uzpafYW5pxGSnTPv7fygNbY5LjispKGr0fdXNuZgAAoJljUJnbC20ZKL7wb7vXO9s5zBo6XiK5zSiL6XnZ89YsPnzxtGXVQHpe9rebVny7aUWgj/+AsK4Dwrp1Dgi+dfr4O4lJjntjydcih9No79f6jhnDw2dqvxFrDu8U+b4VlarP1v629siuMd0H9Avt4uXk6mTvUFRWklWQdyzm3NZTh0QOcVFlxsDRLYwZRdaEFDJ5l4DgE1cuiH9JYlbap2t/a6w20963lfjCyTkZNa7qytc+CzPmSKx9lG3GzQwAABAIcRv+7t7+7t7J4no86vX6L9cv3XH6yN39RnRtG+rl7CaXyXKLC6+lJu49f3Jb5CGjJuUzN9fTk6+nJy/Zs9FKoWjj5Rfo49/Wp2Wgj7+bo5O9tZ29tY2dja2VQlmpriwqK03Ly4pOun4oKvJkbJT4sTf6VPvo1DPj7t1z7kRecaH4dY7LSPlhy58/bPmzjtvu7uj81F33NGLlD+/S26hA2Li6tQ213HbenJsZAAAgEOI2xvUctGjbavHlo5OuRyddb8IVolKrL6fEix8kQ6TwVu0Cqp26w9nOYd4Dzz+9cK7eFI81iieVSOY9+IKDjV0j1vmorv2+XLfUfB63q15oy0BPZ1eRk0+am+bczAAAQHPGM4R3NGPgaPFjD4qtbqn0rh4DqdsbPT767hrL9A3p/My4ext4xZ4bP7N3UMfGrRxHW/vJfYdbyq6USCSTeg+13KbYbJsZAAAgEOI2nO0dZ481cT+uZ8fd2yUwmLqtMrhDD5GzwD0+6u5ZQ8c32Io9MGzCIyMnm0MVPTl6qmlvH/Vs36FD63b1tLYzB99lb2NruQ2y2TYzAABAIMTtLteGju8V1MFUSxvfa/AjI7j4+39tvFp8NOtZ8eVfmfLQs+Pvu+3IPSYkkUieGXfvy5MfNJNacrZ3fOuex021tK6BId/OftOowUuNXdtXpzxs0c2yeTYzAABAIMTtakcq/eLRV4L82tR9UcM69/5g5tP1fZVpQYL82vzywoeOoqcyN3h81N1fPfaqs51DPa2Vk639F4++8sToqWZVV2O7DzDJbavhnXv/+Ox7Ju8IfZNJfYZa+l2v5tnMAAAAgRC34Whr/+sLHwzt2LMuC5k1dPwXj74ik8qoT0EQpBLJjIFjlr/8ibujcy1ePrRTr3Vzvhndrb/J0/WILn3WzVkwvHNvM6y0lyc/OHPwXbV+uVwme37CzM8ffcVK0RBTn78w4f737nvKztrGcltp82xmAACgGWKU0Zo52Nh9/cTry/dt/m7zSpW60qjXejm7vX3PE4M6dKcaBUGQSCRDOvR4cuz04LrddHVzcP704ZceGj7xp+1/HbwYqdPp6hhQ+4V1fWrM9LBWbc256l6b+kiIf8Bnf/9eVFZi1Gs7BwS/Me3REP+AhlzhKX2HD+7QY/m+zZtO7s8pKrDE5toMmxkAACAQ4o5mDR0/ruegFfu3rDq0o7i8tMbyvm6eMwffNaXvcFsrawvazCC/Nts/WHQlNeFqauKV1ISraUmpuZkarbZOl8JSaYh/wJCOPe/qPsDXdLNvh/gHfPPE65kFuZtPHjgQdSo68ZrOmAkDJBJJiH/AoPDuE3sP8XH1sIi9M77X4H6hXZbt3fT3sT01xkKJRNKrfYf7Bt/VWN9HuDo4vTDx/ucmzIxKiD199VJsWkJSVnpOUUFRWYlKo65jvmowzbCZAQCAZkXSwJNuNQEqtfpC/JWIqxfPx13OLswvKC0uKiuRSaW2VjZujs4BXn5Bfq37hXYJ9mvTNJ4Y1Ol0Gfk5yTmZKTkZGfk5ecWFeSVF+SVF+SWFpRUVao26UqOu1Ki1Op1cKlPI5XbWtk529h6OLr5unq08fYL82oS1DGyAadYKSoqiEq7GJMddz0jJyM/JKswrKS9TqVWVGo1CJrdSKO2tbTyd3bxc3AK8/UL8Azq0bufm4GyhO0Wt1ZyIOR9x9WJMclxKTmZBSZFKo1bI5HbWNj6uHoHefl0CQ/qFdvFyduOApZkBAAAQCAEAAAAAN2NQGQAAAAAgEAIAAAAACIQAAAAAAAIhAAAAAIBACAAAAAAgEAIAAAAACIQAAAAAAAIhAAAAAIBACAAAAAAgEAIAAAAACIQAAAAAAAIhAAAAAIBACAAAAAAgEAIAAAAACIQAAAAAAAIhAAAAAIBACAAAAAAgEAIAAAAACIQAAAAAAAIhAAAAAIBACAAAAAAgEAIAAAAACIQAAAAAAAIhAAAAABAIAQAAAAAEQgAAAAAAgRAAAAAAQCAEAAAAABAIAQAAAAAEQgAAAAAAgRAAAAAAQCAEAAAAABAIAQAAAAAEQgAAAAAAgRAAAAAAQCAEAAAAABAIAQAAAAAEQgAAAAAAgRAAAAAAQCAEAAAAABAIAQAAAAAEQgAAAAAAgRAAAAAAQCAEAAAAABAIAQAAAAAEQgAAAAAAgRAAAAAACIRUAQAAAAAQCAEAAAAABEIAAAAAQFMnpwoawMvvv3U9IV4QhA9efatTWIcms10PPT+7oKhQEITvP/nSz8fXVBVSzV8bvSZ/Xbls867tgiDMmHT3jElTadscBdVQVap27t978kxkclpKaVmZVqsVBGFo/4HPP/ZUVZmYq1d27N9z5drV/IICVaXK8Mtl3/3s6OBAmwGfCxbxuQAABMKm6YtF3x45eVwQhF5du7/5/MvVF87KyX7ilecNP3/y1vsh7YOoQMByFRUXR54/c/rCuaSUlMLiwtKyMkd7BydHp/YBgV07du7asbNSoRCzkLc++SAlLbWaMn9v3fjH2tV6vZ46BwAABEIAaGQVKtWG7Vs27NhSUVFx4+/zCwvyCwsSkhN3Hdzn5uo6c8r0If0GSiSSahb125/Lq0+D8UmJpEEAAEAgBACzkJuX9+FX8xNTkmss9u0vP0aeP/viE8/c6VZhZWXlkYjjhp9HDh42Zex4d1c3ufw/59t9Rw4a0qCHm/szDz/etk2gvZ0dewEAABAIm6Av3/+YSqBCYOZp8LWP3snNzzP8097ObtTg4T27dPP29LKztS0qKU5MTj4eeXLvkYOGRwGPnTpZVFz8watvyWSyW5eWmJqs0WgMy3ly1sO3LROXmGD4Yeq4SZ3DO7ILwOcClQAABEIAaAQ6ne6LH7+tSoO9unZ/9pEnHeztqwq4Oru4Ort06dBxwui7Pv3u6+S0FEEQLl6+tHztqofumXnrAktKSg0/eLl73jYNCoJQXFpi+MHX25tdAAAAGgvTTgBo7rbs3hETe8Xwc59uPV975sUb0+CN/Hx85735Tgvvf8ZO3Lhj69W467cW02o1hh9kctmd3lSr0Rp+kMv4Yg4AADQaLkQaQjWDYt80QndaZsa+IwfPXDiXk5dXXFIsl8n/+mXZjeUrVKoDRw+diTofn5RYVFwsCIKjg0PbNgG9unYf0Kvvne5FiFFQVLj/yKGzFy+kpKWWlJYIguBg7+Do4ODp7tExNLxLeEdfbx9jl3n8dMTXP35fqVYLgjBy0NDZDz4qlUqF+h8lvC61pNfrj0acOHDs8PXE+OKSEkd7Bx9v777dew0bMNjayqoua3XTvk5KSd59aP/Zixfy8vN1Oq2bi1uXDh3HDBtRFTbqaQMFQUhITtx/9PCFSxdz8nLLyssd7Oy9Pb06h3ccMWiIm4trfa98/W1X7Wi12o07txp+dnV2efbRJ6t/I0cHxxefePr1ue/qdDq9Xr9u26bXn33J8Kcr16++/tG7NxaOvX5t0kP3Vr8Cb378/o3/vPWgqF21GHtuua1XP5xjSLyP3Dtrwqix1R3skRGffv+1IAhuLq6Lv/zOcKTXsdXl5uU9+r9nBEGwtbFduejXO731oqW/7Ny/VxCEWdNm3H3XRJNXQh03ZMP2LUtWrxAEYfjAIc8+8sRNf1VVqu576lFDP+SWLfy+nff5bT5B3nvremK8IAjz3nw3LCjkTluXnZuz68C+U+fO5OTlqFSVzk5Owe3ajxk6IrR9cDP/XKiPrQAAAiHqxcYdW/9Yu1qtUf9/OBH+MwLhwWNHflu1vLCo6MZfZueqsnNzjkdGrN647rVnXmzTslUt3vrgsSM/LvutvKL8P1dj+Xm5+XnxSYknz0QKgrBi4a92trbil7lj3+6flv9uGDZj+oQp902Z1jDVWJdaKiou/vSHr6Mvx1T9Jq8gP68gP/pyzJbdO159+gVTreTaLRv/XP+X4SrQIDUjLTUjbef+vQ9Mv3f8yDH1tIFqjfqnpb/t/Xc4k6qrpYKiwsvXYtdt2zRj4t1T7ppQfytfT9tVFxFnT+fm/dNZdMpdE8Q08nYBgb279Th26qQgCCdOn8ovKHBxdjbD9iz+3HIno4cMNwTC3Qf3Vx8Idx/cZ/hhxKAhN6VBk7S6BjjB1qh2G9IhNMzwQ1RM9K3LvHTlStWhlJSaUlBU6OzodGOBktLSuKQEQRCUSmX7wLZ3rv/9v65cWqFS3dBIcrJzcw6fODZpzLjbdmxuJp8L9bEVANDE0GXUXGzbs/P3VX/ceLEiCMKNlx2rNvz99c8/3HRdeKP0zIw35r53LT7O2Lc+Hx31zeKFN31e1tHKdWt+XPabXq+XSCSzH3ikwdJgXWqpvKL83c/m3pgGb3rhh1/Oz8nNrftKbtm944+1q24MVDdecf66ctnGHVvrYwM1Gs37X3yy5/CBO011UFlZueyvPxf/saSeVr6edlwdnb908Z+vx+Tyof0HinzVyMHDqg7Si5cvmWF7Fn9uqcaAXn0NF8rJaSmXr8XeqVhOXu7ZixcEQZBKpSMGDjV5q2uAE2yNar0hAS1b29vZC4KQmZ2VlZN9018vxFy88Z9Rl24OjdFXYgzvGNy2vUJ++1Ft9xza/8PvP9+YBm+0YfuWXQf2Ns/PhfrYCgBoerhDaDaBcO8uQRDaBQROGTshpH2Qk4PjjbOcHT11YtWGtYafO4SEjRw8NLhteydHJ0EQsnKyI8+d+XvrxuKSElWl6tPvv/5h/ldiJs6usmbTesMFh7Oj09TxkzqFhXu4eSjk8uLSksKiouyc7HPRUWejLlQ76dr/0+l0C5f8sufQfkEQFHLF/556tk+3ng1Th3WspSWrVyQkJxl+DmkXNHX8pKDAdkqlMjM78+Dxo5t2bC0oKjx+OqLu67lj325BEFq28Ltn4t3hwaF2trY5ebnHIyP+2ryhrLxMEIRlf/3ZMTT81ts+ddzAZX/9WRV3/Xxb3DNhSofQMHtbu7yC/Iizp9dsWmfojrh1z86gtu0G9u5n2pWvvx1XRzGxlw0/tGnZytZG7F2CkHbtZTKZIRhHx14e0LuvIAhBge02LPlTEITIc2fmfvO5IAjtA9t+9s5Ht13CM2+8nJqRJgjCJ2+9H9I+qP6qpfpzS/WUSuWQfgO37N4hCMLug/uD27a/QyD5JyZ179TFzdXV5K2uvk+wYtR6QyQSSXhwyInTpwRBuBATPXzA4P8kwJhoQRAcHRyKS0r0ev2FmIuGtvT/ifHfLyw6hoTdad02bN8iCEJ4cOiEUWOD27azs7UrKCo8dfb08rWrSsvKBEFYue6vYQMGG9Xpuml8Lph2KwCAQNhMnTwTWeMjQKYyqE//Fx5/6tZnb1SVqp+W/W74+bGZD44bMfrGv/r5+Pr5+A7s0++tjz/IyMrMzs3ZfXDfXcNHiX/fq3HXDD+8/+pbrf1bVv3e2dHJ2dGplZ9/985dRS5KVan6fOG3kefOCIJgZ2v71guv3PjES72qYy1lZGXuOrCvake8+MTTVdeL/r5+9999T9cOnd7/4pPKykqTrG2HkLB3XnpNqVQa/unt6TV57Pjunbu89fEHxSUlWq12+dpV7/7vdRNuYHZujuGyXhCEjqHhc158terdPd09xo0Y3atr97c+/iA7N0cQhKWrV/br0ftOl4+1WPn623F1l/nvTZvAVm3Ev8pKaeXr5WMYbvTW2z6N3p5FnlvEGDVkmKHlHI04/tjMB2ysbW4qoNfr9x4+8G/h4Tf+yYStrv5OsGLUcUM6hIQZAmHUpf8EwrLyMsPsI907dYlLTEhITrpwyx3CqH/vP3e4cyAUBGHi6Lseumdm1VnLzcV19NARbVq1fmPue3q9vqCo8MKl6C4dOja3zwUTbgUANGF0GTUXbq6uTz/82G0vVvYdPlRUXCQIwoDefW+6Lqzi6uzy+P0PGX4+FnlS/Pvq9Xq1RiMIgkwm8/dtUZdNKC4peffTeYZPfVdnl4/fer/BPvXrXkt7Du03fJHs5ur61EOP3Xr3ILR98PQJU0yyqtZWVi89+UzVBWUVf1+/R+97wPDz2ajzhotLU23gzgN7dTqd4YLs5dnP3fruHm7uLzz+lOHn3Pw8w6M1plr5+ttxdaTVaisqKgw/O9g7GPVaRweHf1t+sbm1Z5HnFjH8ff0Mo5JUqFSHTxy7tcC5i1GG3e3h5t61Q6f6aHX1eoIVo44bUpXlbnqM8OLlGMNiO4SEGcpkZmfdeOwUFRclp6YIgmBtbd22TcCdVi+wVZsb02CVoMB2Xf7dI1fjrze3zwUTbgUAEAjREIb1H2SlvP0glqfOnzH8cFNfo5t0DutguCCIvXZN/PtKJJIWPr6GK+N12zYZ9VDNjbJzc96c996V61cFQfDz8f30nQ9b+fk3ZAXWsZaqHiQbNXjYnUYTHTtshEk6K/bv2cfV2eW2fxrQq6+Lk7PhUiYq5pIJN7Cq49mQfgOdHB1v+9rw4NB2AYH/lL/dABi1Xvn623F1VFb+/w8XWVsbN4qsjbW14Yfy8nJza88izy0ijR76z32/3Qf33/rX3Yf+ubU+cvDQmzKJqVpdvZ5gxajjhrRs4WcYKiavIN/QT/imfNgxJLwqNFa9lyAIUTGXDOfk0PbB1dw7HXFLzVep6uWb9+80m83nc8FUWwEATR5dRmvQq2v3N59/ufoyWTnZT7zyfB3fKLhd0J3+dPnqPzOkffDlfMMPt36w3fgbtUZdVl4m/mmoCSPHLFzyiyAIK/5es/fwwZ5duoW0C2rbJsDDzV3kEhKTk35duSyvIF8QhKDAdnNeeu1O07jVn7rUkl6vj09K/OfKLDT8Tm9ha2Mb2Dog5t83qrWOYXd8C5lMFhYccuTkcUEQ4hLjbxzjpI4baOiZZogQ1axbl/COhlElryfEmXDl62nH1V1VqBMEoaJCZdRry/+9tWhjY2NW7Vn8uUWkvt17/eKwtKi4+Gr89YTkpBu73hUVF0WcPW3Y+8MHDrlp9UzV6uquLpVgkg0JDwk1HBpRl6KrZmcxZD9fL283V1cbG2upVKrT6S7ERA/791uAqiFnOlbbXzSgZes7/cnJwfHW7z6az+dC3bcCAAiEaDiGWyu3qlCpqj7IDZ2LRF6qir9iHjl4WF5BwZpN63Q6XUZW5qad2zbt3CYIgouzc8fQ8AE9+3Tr1KX6ARi++ul7w+gaXTt0ev25l+p4O6IW6lhLZeXlGs0/M4l7e3pV8xIfL6+6B0Jvj2rfwtPb8ENhcZGpNrC84v830Mfbu5qXVF2qGkbIMMnK19+OM8EZUC63trIyDM9obM/PqipysLM3q/Ys8txiVC0N7T/IMHLJ7oP7qvqpCoKw78ghQ9Pq2aXbTW9kwlZXfydYcRVrgg3pGBJmCIQXYqJHDx1hyNJJqSnCv/NS2NrYBrRqfS0+7saBRqvutFf/AKHtnadMqOolq9PrjNrqJvC5YJKtAIDmgC6j5kJxh76IpWWltVmckV1jZky6e+H8ryaPHd+yhV/Vp2N+QcHBY0fmfvP582+/Vv3zJ3LZP98sZOfmlpU3wgDfdaylqqfIBEGwtrKu5hXV/1Uka+tq3+LfjovlN6xVHTewvFz0BlZ1g7zDQO21WPn623Em4enhafjBMNubSKpKVVpm+j9LcPcwq/Ys8txilFGDhxnODAePHzFMKW5gGDdSEITR/x1OxrStrv5OsKICoSk2pCrRXbz8Ty/Qqu6gHUPCbyxT1a00Nz8vLSNdEAQ7W9uAVq0b/rxq6Z8LJtkKAGgOuENo7m7s0vbT5wu8/r14NTlvT68Hp9/34PT7SkpLr8VfvxR75ezF84buT8lpKe/M/2j+nA9v7Cp2o//NfvanZb/lFeQnp6XM+eSjj96Yc6fHzMyzlm4MORWqijs9Q2j4a93XtqLasFTVcfHGjarjBtrYWIvchKp1u3UwyVqvvDk072qEtgtKSkkWBCEuMaGsvNxWXP/PmKuxVZMxhgYFW+hRL56Pl3fH0PDz0VElpaXHI08O6tNfEISY2Csp6WlVf62/VtfIJ2FTbIiPl7e7q1tOXm5RcXFiSlJr/1aG7qASiaRDSKihTMeQ8PXbNgv/diutesIwPDi0se5iWfTngkm2AgCaA+4QmjtbG9uqyYgTU5Ib4B3t7ew6h3e8b8q0z9+du2DuZ77ePoIgVKhUK9etudNLWvj4znvzXcP8Y6kZaXM++TA3L8+CasnWxkYu/+fLkYyszGpKpmdm1n1tM7KrfYusDMMPVQ//1H0Dbaz/fwPTMzKqKZma8c9dr6ohNOu+8mbVvG9l6LAnCIJGo9l/9JDIV+3+d5ISiUQSHhxq6Ue9GFX3AKuGlqlmOBmTtDqR3R3Lyur37pOpDp8bxhq9VPX/LVv4Of57sIQGBRlGjjGMSSOyv2jDsMTPBZNsBQAQCGEW2rdta/jheGREA791Kz//2Q8+avj5xrHvbuXj5f3xm+8ZntRPy8x4e/6H4iceaPRakkgkVROp3zoP2P9fd5aXmWTQi2reQqfTRV/5Z/LrgP9Oi1fHDazqcnYuOqqakueiLxh+CGwdYMKVN8/mbdCrS/eqGxfrtm4qKy+r8SXX4uOOn/5nbXt37VEf9z0avVpu1bNLNxdnZ0EQoq/EpGdmlJWXH404KQiCXC4f1n9QfbS6qjulKpXqxn6qN6ka8aWemOrwuXEc0aruoDfeWbVSWrUPaCsIQlRMtF6vr7pDaA6B0EI/F0yyFQBAIIQZXId17mb44dCJownJiQ387j7/DrJSoVJV9ZG7LS8Pz4/fes/QvS0jK/PtTz6sjwm766mWqh7j2XVgr6ry9qNNbt+3u5qrUvGORBzPLyy47Z8OnziWX1Ag/LcjmWk28N/rzv1HDxUW3X7El+grMbHX/5m9oNMdRlut3cqbbfM25JkJo8Yafs7Nz/vht8XVj+NSXFLyzeKFVWUmjx3f9I7625LJZMMHDBEEQa/X7zl04NCJo4YjpU/3no53uCFcx1ZnbW1tZ/vPMLlXrsXe/uWXY26cyKGemOTw6fjvvejoK5fP/xssbwp7hn8Wl5ScPBNpOH86Oji2bOFnbp9KlvK5YKqtAAACIRrZyMFDDaN1a7Xaj77+rJouZCWlpX/8vfq2k0ffSVpG+heLvq3miupoxAnDD44OjtVMhGXg4eY+7813DQN1ZuVkv/3Jh5nZWRZRS8MHDjb0ecvJy/1x6W+3DvF/+Vrs6o3rTLKqFRUV3/y88NZsmZKe9uufyww/dwnveNPA6HXcwFGDhxk64JWWlX310/e3vntOXu6CxYsMP7u5uvbs0s2EK99YzVuk8SPHBLVt90+DP3Xi8x8WlJSW3Ol4eXv+hylpqYZ/Thg1tn1gW4s76uuyVobDZN+Rg7sO7DX8cvTg4XcqX/dW167NPzP7rd2y8dajMjs3Z8Evixpgw01y+Li7uhnOjWXlZRt3bBUEQSqVhgeH3DY0/rn+r38iYmM8QNg0PhdMuxUA0IQxqIwFsLG2eWLWw18u+k4QhNy8vFfef3tI/4H9evRq07KVna2dqrIyvzD/Wlzc6QvnTpyOqFSrn3n4CfEL1+n1R04ePxpxIjQouG/3XsHt2nu5e9hY2xSVFKelp+87emjfkYOGkr26dhOzQHdXt3lvvvvOp3PTMtKzc3Pe+uSDua+/4+Plbea15OPlPWLgkF0H9wmCsP/ooczsrKnjJga1ba9UKjKzsg6dOLph+xaT3B40OB8d9eoHb0+fOKVDcKitjW1uft7xyIi/Nq8vLSsTBEEmk82ceo9pN9DDzX3ciNGGIdfPR0e98v5b0ydM6RASZm9nl1eQH3H29JpN66pufTw4/b5qLo9qsfL12rwPHjvy9c8/GH5e9OnXtWhsMpnslaeef+2jdwx3OI+fjoi6fGn00OE9Onf18fS2s7UtKi5OTE0+durkviMHq2YgCG0f/OD0+yzxqK81Dzf3bh07R54/m19YYLhR7OfjG/bfSGPaVjegd19DL83z0VEfffXptAmTA1q1lkikWTnZEWci12/fXFxS0jAbbpLDp2NImOEpZUPCD2zV5qaZQoLatlMqFJVqddVXAFXPuDakpvG5UJetqPtZBQAIhDCxAb365uTmLvvrT71er9aodx3YW/X1vEno9froyzHRl2PuVMDFyXnm3WKv8t1cXOe98e47n36Ukp6Wm5f39icffvTGnKoZusy2lh6acf/l61cNA05eir384VeXbyrg7OgU0i6o6uGxWhs9ZPiO/XsSU5I//2HBbQvcP/WewNs9g1fHDXxg2r3XE+INj/klpaZ8sejb2xa7a/iogb37mXzlG7F5i7zi/+ydjz766lPD1HAlpSVrN29Yu3nDncr37tbjf08+W693FcyhWm41asjwyPNnb/xnvba6QX36b961PSE5SRCEM1Hnz0Sdv6mAt6dXKz//k2ci63vDTXL4dAgJM3zrdKewp5Argtu2vxATfcNLQhtrXzeNzwXTbgUANEl0GbUYk8eOn/PSa9UPQO/o4PDAtHsH9ukrfrEtvH1efeaF6kfcbhcQ+Mnb7zs7OolfrIuz89w33zU8+pJXkD/nk4+qetmZbS3Z2tjMfX1OSPug277Ky8PznZdfd3dzq/tKjhs55r4p02+bJeRy+cMz7p88Znx9bKBcLn/vlTeHDRh8px5oSqXy/qkzbpx23LQr3/DNuxaZcPqEydXMO2K4rn32kSdef/YlpVJpoUd9XXTv1KWqP7BSoRjSb0D15evY6uRy+ZvPv3yn+zPt2gR+8Opbzk5ODbDhJjl8bkqAHW83WsyNZVydXRogMjXVz4V62goAaHq4Q2hJunXsvOjTr0+cPnXmwrnL168WFBaWV5RbW1m5u7q1axPYrXOXHp26Vg2PLpJEIunXo3e/Hr2vXL96NOLEpdjLGVmZ5RUVVkordze3tq0D+vXs3bVDp1o8xOLs6DT3jXfe/WxeQnJSfmHB2/M//Oi1OS39/M25lhwdHD9+870jJ4/vP3Y4PjGhqKTY0d7Bx8u7T/eeIwYOsba2PnD0sElWcvqEyT27dN11YN+FSxfzCvK1Wp2bq2uX8I5jho308/Gtvw1UKhTPPfrkuBGj9x89dOHSxZy8vPKKcns7O29Pry7hHUcMHGoYI77+Vr6Bm7exrK2t75syfdyIMRHnTp+5cC4pJbmgqMhQRc6OTu0C2nbr2Llbx84NEAXNqlpuOmP06tp9y+4dgiD069nH3s6+xpfUsdV5eXh+89H8Hfv2HI+MSElPrVCpnBwcW/r5DejVd1Cf/g356FfdDx9nRyd/X7/ktBRBEGQy2W2/fuoYEr5C+GcWhMYaX7RpfC7U31YAQBMjufUxfQD14aHnZxcUFQqC8P0nX9YlOLHyaFzPvfWqIdLMn/NBcNv2VAgAABaNLqMAALEuXLpoSIMt/fxJgwAAEAgBAM2FXq//4+/Vhp9HDhpKhQAA0ATwDCEAoAY6nS4jO2v1xr8Nc6/b29kNGzCIagEAgEAIAGjKTp6J/OTbL2/65d3jJtpY21A5AAA0AXQZBQAYoWNI2ISRY6kHAACaBu4QAgBEfFrI5d6eXgN795s8dlxDTvYAAADqFdNOAAAAAEAzRZdRAAAAACAQAgAAAAAIhAAAAAAAAiEAAAAAgEAIAAAAACAQAgAAAAAIhAAAAAAAAiEAAAAAgEAIAAAAACAQAgAAAAAIhAAAAAAAAiEAAAAAgEAIAAAAACAQAgAAAAAIhAAAAAAAAiEAAAAAgEAIAAAAACAQAgAAAAAIhAAAAAAAAiEAAAAAgEAIAAAAACAQAgAAAAAIhAAAAAAAAiEAAAAAEAgBAAAAAARCAAAAAACBEAAAAABAIAQAAAAAEAgBAAAAAARCAAAAAACBEAAAAABAIAQAAAAAEAgBAAAAAARCAAAAAACBEAAAAABAIAQAAAAAEAgB/F97dkwEAADCQOwwhBhs4H9HAxMDiYRufwUAAEEIAACAIAQAAEAQAgAAIAgBAAAQhAAAAAhCAAAABCEAAACCEAAAAEEIAACAIAQAABCEJgAAABCEAAAACEIAAAAEIQAAAIIQAAAAQQgAAIAgBAAAQBACAAAgCAEAABCEAAAACEIAAAAEIQAAAIIQAAAAQQgAAIAgBAAAQBACAAAgCAEAABCEAAAACEIAAAC2IrusAAAA8JCHEAAAQBACAAAgCAEAABCEAAAACEIAAAAEIQAAAIIQAAAAQQgAAIAgBAAAQBACAAAgCAEAABCEAAAACEIAAAAODALYBIYv04gJAAAAAElFTkSuQmCC', 'base64');

const PUBLIC_BUCKET = 'skilllink-public';
const EVIDENCE_BUCKET = 'skilllink-evidence';
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function loadConfig(env) {
  const int = (v, d) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
  const trust = env.TRUST_PROXY;
  return {
    port: int(env.PORT, 3000),
    production: env.NODE_ENV === 'production',
    supabaseUrl: (env.SUPABASE_URL || '').replace(/\/+$/, ''),
    anonKey: env.SUPABASE_ANON_KEY || '',
    serviceKey: env.SUPABASE_SERVICE_ROLE_KEY || '',
    trustProxy: trust === undefined || trust === '' ? false : trust === 'true' ? true : trust === 'false' ? false : /^\d+$/.test(trust) ? Number(trust) : trust,
    corsOrigins: (env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean),
    appHtml: env.APP_HTML || 'skillLink.html',
    // '' = search the whole world. Set GEO_COUNTRY=ph (or any ISO code) to limit typed-address lookups to one country.
    geoCountry: (env.GEO_COUNTRY === undefined ? '' : env.GEO_COUNTRY).trim().toLowerCase(),
    // Decimals kept on a provider's public map pin: 2 = about 1 km (an area, never a street address), 3 = about 100 m, 5 = exact.
    areaDecimals: Number.isInteger(Number(env.MAP_AREA_DECIMALS)) && env.MAP_AREA_DECIMALS !== '' && env.MAP_AREA_DECIMALS !== undefined ? Math.min(5, Math.max(0, Number(env.MAP_AREA_DECIMALS))) : 2,
    timeZone: env.APP_TIMEZONE || 'Asia/Manila',
    siteUrl: (env.SITE_URL || '').trim().replace(/\/+$/, ''),      // where the password-reset email sends people back to, e.g. https://skilllink-blue.vercel.app
    adminEmail: (env.ADMIN_EMAIL || '').trim().toLowerCase(),
    adminPassword: env.ADMIN_PASSWORD || '',
    passwordMin: int(env.PASSWORD_MIN_LENGTH, 8),
    adminIdleMs: int(env.ADMIN_IDLE_MINUTES, 30) * 60000,
    adminMaxAttempts: int(env.ADMIN_MAX_ATTEMPTS, 5),
    adminLockMs: int(env.ADMIN_LOCK_MINUTES, 5) * 60000,
    disableCsp: env.DISABLE_CSP === '1' || env.DISABLE_CSP === 'true',
    disableRateLimit: env.DISABLE_RATE_LIMIT === '1',
    // --- AI word filter (chat + reviews). MODERATION=off disables both layers.
    geminiKey: (env.GEMINI_API_KEY || '').trim(),
    moderationKey: (env.MODERATION_API_KEY || env.GEMINI_API_KEY || '').trim(),
    // Optional, comma separated. moderation.js adds its own fallback models, so a stale name here cannot switch the AI layer off.
    moderationModel: (env.MODERATION_MODEL || '').trim(),
    moderationTimeoutMs: int(env.MODERATION_TIMEOUT_MS, 6000),
    // HEALTH_DETAILS=1 lets /api/health show the AI status in production too (add ?probe=1 for a live Gemini check)
    healthDetails: env.HEALTH_DETAILS === '1' || env.HEALTH_DETAILS === 'true',
    moderationEnabled: !/^(off|0|false)$/i.test((env.MODERATION || '').trim())
  };
}

class ApiError extends Error {
  constructor(status, code, message, details) { super(message); this.status = status; this.code = code; if (details !== undefined) this.details = details; }
}

const log = {
  info: (...a) => console.log(new Date().toISOString(), 'INFO ', ...a),
  warn: (...a) => console.warn(new Date().toISOString(), 'WARN ', ...a),
  error: (...a) => console.error(new Date().toISOString(), 'ERROR', ...a)
};

const CODE_STATUS = { not_found: 404, forbidden: 403, conflict: 409, invalid: 422, unauthorized: 401 };


function mapDbError(error, where) {
  const m = /^SL:([a-z_]+):([\s\S]*)$/.exec(error.message || '');
  if (m) return new ApiError(CODE_STATUS[m[1]] || 400, m[1], m[2].trim());
  const code = error.code || '';
  if (['22P02', '22003', '22007', '22008', '22001', '22023', '23502', '23514'].includes(code)) {
    return new ApiError(422, 'invalid', 'Some of the information you entered is not valid.');
  }
  if (code === '23505') return new ApiError(409, 'conflict', 'That already exists.');
  if (code === '23503') return new ApiError(409, 'conflict', 'That item is no longer available.');
  log.error(`database error in ${where}:`, error.code || '', error.message || error);
  return new ApiError(500, 'server_error', 'Something went wrong on our side. Please try again.');
}

const ah = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidParam = v => { if (typeof v !== 'string' || !UUID_RE.test(v)) throw new ApiError(400, 'invalid', 'Invalid id.'); return v.toLowerCase(); };
const idParam = v => { if (!/^\d{1,15}$/.test(String(v))) throw new ApiError(400, 'invalid', 'Invalid id.'); return Number(v); };

const bodyOf = req => (req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {});
const pick = (obj, keys) => keys.reduce((o, k) => (obj[k] !== undefined ? (o[k] = obj[k], o) : o), {});
const first = v => (Array.isArray(v) ? v[0] : v);
const qstr = v => { const x = first(v); return typeof x === 'string' ? x : undefined; };
const toStringList = v => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [])
  .filter(x => typeof x === 'string').map(x => x.trim()).filter(Boolean);
const peso = n => '₱' + Math.round(Number(n) || 0).toLocaleString('en-PH');
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// The 25 passwords attackers try first (credential stuffing / guessing), plus trivial patterns.
const COMMON_PASSWORDS = new Set(['password', 'password1', 'password123', '12345678', '123456789', '1234567890', 'qwertyui', 'qwerty123',
  'qwertyuiop', 'iloveyou', 'iloveyou1', 'admin123', 'letmein1', 'welcome1', 'welcome123', 'abc12345', 'abcd1234', '11111111', '00000000',
  'passw0rd', 'p@ssw0rd', 'skilllink', 'skilllink1', 'skilllink123', 'monkey123', 'dragon123', 'football1', 'baseball1', 'superman1']);
function weakPassword(password, email) {
  const p = password.toLowerCase();
  const local = String(email || '').split('@')[0].toLowerCase();
  if (COMMON_PASSWORDS.has(p) || /^(.)\1+$/.test(p)) return true;
  if (local.length >= 4 && p.includes(local)) return true;
  const hasLetter = /[a-z]/i.test(password), hasOther = /[0-9]/.test(password) || /[^a-z0-9]/i.test(password);
  if (!hasLetter) return true;                          // digits only
  if (!hasOther && password.length < 12) return true;   // short and letters only
  return false;
}

const validTimeZone = tz => { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; } };


function whenLabel(date, time) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Intl.DateTimeFormat('en-PH', {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC'
  }).format(new Date(Date.UTC(y, m - 1, d, hh, mm)));
}

function localNow(tz) {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
  }).formatToParts(new Date()).reduce((o, x) => (o[x.type] = x.value, o), {});
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

function shiftDate(date, days) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
}
const dowOf = date => { const [y, m, d] = date.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
/** rule = a schedule object ({mode:'weekly'|'dates'|'single', ...}) or, for old data, the words Weekdays / Weekends / Every day. */
const isOpenDay = (rule, date) => {
  const dow = dowOf(date);
  if (rule && typeof rule === 'object') {
    if (rule.mode === 'weekly') return (rule.days || []).map(Number).includes(dow);
    if (rule.mode === 'dates') return (rule.dates || []).includes(date);
    if (rule.mode === 'single') return rule.date === date;
    return false;
  }
  return rule === 'Weekdays' ? dow >= 1 && dow <= 5 : rule === 'Weekends' ? dow === 0 || dow === 6 : true;
};


const toRad = d => d * Math.PI / 180;
/** Splits "12 Rizal St, Carmen, Cagayan de Oro, Misamis Oriental" into address / city / province (the last two parts are city and province),
 *  the same way the profile page does, so the provider's public page follows what they typed. */
function splitLocation(text) {
  const p = String(text || '').split(',').map(x => x.trim()).filter(Boolean);
  if (p.length >= 3) { const province = p.pop(), city = p.pop(); return { address: p.join(', '), city, province }; }
  if (p.length === 2) return { address: '', city: p[0], province: p[1] };
  return { address: p[0] || '', city: '', province: '' };
}
/** Straight-line distance in km between two {lat, lng} points. */
function haversineKm(a, b) {
  const h = Math.sin(toRad(b.lat - a.lat) / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(toRad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}
const validPoint = p => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
/** Looks for coordinates in a database row without depending on the exact column names. */
function findCoords(o, depth = 0) {
  if (!o || typeof o !== 'object' || depth > 2) return null;
  const num = v => (v === null || v === undefined || v === '' ? NaN : Number(v));
  for (const [a, b] of [['lat', 'lng'], ['latitude', 'longitude'], ['lat', 'lon'], ['providerLat', 'providerLng']]) {
    const p = { lat: num(o[a]), lng: num(o[b]) };
    if (validPoint(p) && !(p.lat === 0 && p.lng === 0)) return { ...p, exact: true };
  }
  for (const k of ['location', 'coords', 'coordinates', 'position', 'provider']) { const r = findCoords(o[k], depth + 1); if (r) return r; }
  return null;
}
/** A pin sent by the browser ({lat, lng}, numbers or numeric strings), or null when it is missing or not a real place. */
function pinFrom(o) {
  if (!o || typeof o !== 'object' || [o.lat, o.lng].some(v => v === undefined || v === null || v === '')) return null;
  const p = { lat: Number(o.lat), lng: Number(o.lng) };
  return validPoint(p) && !(p.lat === 0 && p.lng === 0) ? p : null;
}
/** The address text of a provider row: the profile location, or else address + city + province. */
function locationText(prof) {
  if (!prof || typeof prof !== 'object') return '';
  if (typeof prof.location === 'string' && prof.location.trim()) return prof.location;
  return [prof.address, prof.city, prof.province].map(v => (typeof v === 'string' ? v.trim() : '')).filter(Boolean).join(', ');
}
const COORD_KEYS = ['lat', 'lng', 'lon', 'latitude', 'longitude', 'providerLat', 'providerLng'];
const withoutCoords = o => { const c = { ...o }; for (const k of COORD_KEYS) delete c[k]; return c; };
const limitArrays = (v, n = 8) => Array.isArray(v) ? v.slice(0, n).map(x => limitArrays(x, n))
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, limitArrays(x, n)])) : v;


function sniffImage(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  const head = buf.slice(0, 6).toString('latin1');
  if (head === 'GIF87a' || head === 'GIF89a') return { mime: 'image/gif', ext: 'gif' };
  if (buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  return null;
}









function createApp(opts = {}) {
  const cfg = loadConfig(opts.env || process.env);
  const createClient = opts.createClient || require('@supabase/supabase-js').createClient;

  for (const [k, v] of [['SUPABASE_URL', cfg.supabaseUrl], ['SUPABASE_ANON_KEY', cfg.anonKey], ['SUPABASE_SERVICE_ROLE_KEY', cfg.serviceKey]]) {
    if (!v) throw new Error(`Missing ${k}. Copy .env.example to .env and fill it in.`);
  }
  if (!validTimeZone(cfg.timeZone)) throw new Error(`APP_TIMEZONE "${cfg.timeZone}" is not a valid time zone.`);

  const clientOpts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
  const db = createClient(cfg.supabaseUrl, cfg.serviceKey, clientOpts);
  const newAnon = () => createClient(cfg.supabaseUrl, cfg.anonKey, clientOpts);

  const moderator = opts.moderator || createModerator({ apiKey: cfg.moderationKey, model: cfg.moderationModel, timeoutMs: cfg.moderationTimeoutMs, enabled: cfg.moderationEnabled, log });
  if (cfg.production && cfg.trustProxy === false) log.warn('NODE_ENV=production but TRUST_PROXY is not set. Behind a reverse proxy every visitor shares one IP, so rate limits are shared too. Set TRUST_PROXY (e.g. 1).');

  const state = { platformFee: 0.05 };
  const roundArea = v => { const f = 10 ** cfg.areaDecimals; return Math.round(v * f) / f; };

  // Answers that are the same for every visitor (the category list, the public service list) are remembered for a few
  // seconds, so a burst of page loads costs one database call instead of one each. Any successful write clears them.
  const memo = new Map();
  function memoized(key, ttl, fn) {
    const hit = memo.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.p;
    const p = Promise.resolve().then(fn);
    if (memo.size > 300) memo.clear();
    memo.set(key, { p, at: Date.now() });
    p.catch(() => { const cur = memo.get(key); if (cur && cur.p === p) memo.delete(key); });
    return p;
  }
  const bus = new EventEmitter();
  bus.setMaxListeners(0);

  async function rpc(name, args = {}) {
    const { data, error } = await db.rpc(name, args);
    if (error) throw mapDbError(error, name);
    return data;
  }



  /* ------------------------------------------------------ services near a point */

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // Where a provider is. Order of trust:
  //   1. the pin the provider saved on the profile / registration map (table provider_points, migration_provider_points.sql)
  //   2. real coordinates the database returns (skipped once the provider edited their address WITHOUT a pin: they are older)
  //   3. the provider's address text, looked up on OpenStreetMap and remembered.
  // Lookups are queued one per 1.1 s, which is what Nominatim's usage policy allows.
  const places = new Map();
  let geoQueue = Promise.resolve();
  const MISS_RETRY_MS = 90000;

  /** One OpenStreetMap search. A point, or null when nothing was found or the request failed. */
  async function nominatimSearch(q) {
    try {
      const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ format: 'jsonv2', limit: '1', q, ...(cfg.geoCountry ? { countrycodes: cfg.geoCountry } : {}) });
      const res = await fetch(url, { headers: { 'User-Agent': 'SkillLink/1.0 (support@skilllink.example)', 'Accept-Language': 'en' }, signal: AbortSignal.timeout(5000) });
      if (!res.ok) return null;
      const hits = await res.json();
      const pt = hits && hits[0] ? { lat: Number(hits[0].lat), lng: Number(hits[0].lon), exact: false } : null;
      return validPoint(pt) ? pt : null;
    } catch { return null; }
  }

  function geocodeText(text) {
    const raw = String(text || '').trim().replace(/\s+/g, ' ').slice(0, 200);
    const key = raw.toLowerCase().slice(0, 120);
    if (key.length < 3) return Promise.resolve(null);
    const hit = places.get(key);
    if (hit) return hit;
    // Detailed rural addresses ("Purok 3, Brgy. X, Municipality, Province") are often missing from OpenStreetMap, and people
    // misspell cities. The order: the whole address, the same address with the city / country spelling corrected, then the
    // address with less detail (no street / barangay, then city + province only). Four searches at most.
    const fix = SkillPlaces.suggest(raw, 1)[0] || null;
    const base = SkillPlaces.variants(raw);
    const tries = [...new Set([base[0], fix && fix.text, ...base.slice(1)].filter(t => t && t.length >= 3))].slice(0, 4);
    const run = async () => {
      for (let i = 0; i < tries.length; i++) {
        if (i) await sleep(1100);
        const pt = await nominatimSearch(tries[i]);
        if (pt) return fix && tries[i] === fix.text ? { ...pt, corrected: fix.text } : pt;
      }
      // Nothing on the map, but the city is close to one we know: its centre is better than no destination at all.
      if (fix && fix.place && fix.score >= 0.8) return { lat: fix.place.lat, lng: fix.place.lng, exact: false, corrected: fix.text };
      return null;
    };
    const p = geoQueue.then(run);
    geoQueue = p.then(() => sleep(1100));
    places.set(key, p);
    if (places.size > 2000) places.delete(places.keys().next().value);
    p.then(v => { if (!v) setTimeout(() => { if (places.get(key) === p) places.delete(key); }, MISS_RETRY_MS).unref(); });   // retry misses later
    return p;
  }

  // Pins that providers saved. id -> { v, at }: v is { lat, lng } (a pin), { textOnly: true } (address edited without a pin) or null (nothing saved).
  // If migration_provider_points.sql has not been run, this in-memory copy still keeps edits correct until the server restarts.
  const pid = id => String(id).toLowerCase();
  const savedPts = new Map();
  const SAVED_TTL = 10000;                 // short on purpose: another server instance cannot clear this when a provider moves
  let pointsDownUntil = 0;
  async function loadSaved(ids) {
    const need = ids.filter(id => { const h = savedPts.get(id); return !h || Date.now() - h.at > SAVED_TTL; });
    if (!need.length || Date.now() < pointsDownUntil) return;
    try {
      const rows = await rpc('api_provider_points', { p_ids: need });
      const byId = new Map((Array.isArray(rows) ? rows : []).map(r => [pid(r.id), r]));
      for (const id of need) {
        const r = byId.get(id);
        const pt = r ? pinFrom(r) : null;
        savedPts.set(id, { v: !r ? null : pt ? { lat: pt.lat, lng: pt.lng } : { textOnly: true }, place: r && typeof r.place === 'string' ? r.place : null, at: Date.now() });
      }
      if (savedPts.size > 5000) savedPts.delete(savedPts.keys().next().value);
    } catch (e) {
      pointsDownUntil = Date.now() + 5 * 60000;     // do not ask (and log) on every request while the migration is missing
      log.warn('api_provider_points failed (run migration_provider_points.sql):', e.message);
    }
  }
  async function savedPointFor(id) {
    await loadSaved([id]);
    const h = savedPts.get(id);
    return h ? h.v : null;
  }
  const placeOf = id => { const h = savedPts.get(id); return h && h.place ? h.place : null; };

  const providerPts = new Map();          // provider id -> { p, until }
  const POINT_TTL = 10000;                // short on purpose: another server instance cannot clear this cache when a provider moves
  function providerPoint(id, listed) {
    const key = pid(id);
    const hit = providerPts.get(key);
    if (hit && Date.now() < hit.until) return hit.p;
    const entry = { until: Date.now() + POINT_TTL, p: null };
    entry.p = (async () => {
      const saved = await savedPointFor(key);
      const labelled = pt => (pt ? { ...pt, place: placeOf(key) } : pt);      // the city + province shown on the provider's page
      if (saved && !saved.textOnly) return labelled({ lat: saved.lat, lng: saved.lng, exact: true });
      const direct = saved ? null : findCoords(listed);
      if (direct) return labelled(direct);
      if (saved) {
        // The provider edited their address without choosing a pin. The address they edited lives on their PROFILE;
        // api_get_provider reports the city / province typed at registration first, which is the old place.
        try { const me = await rpc('api_me', { p_user: id }); return labelled(await geocodeText(me && me.profile && me.profile.location)); } catch { return null; }
      }
      let prof;
      try { prof = await rpc('api_get_provider', { p_id: id, p_viewer: null }); } catch { return null; }
      return labelled(findCoords(prof) || await geocodeText(locationText(prof)));
    })();
    // A position is kept for POINT_TTL. A failed lookup is asked again soon (it used to be remembered for 10 minutes).
    entry.p.then(v => { if (!v) entry.until = Date.now() + 15000; }, () => { if (providerPts.get(key) === entry) providerPts.delete(key); });
    providerPts.set(key, entry);
    if (providerPts.size > 2000) providerPts.delete(providerPts.keys().next().value);
    return entry.p;
  }

  /** Someone saved a new location. pin = the spot chosen on the map; without one, a provider's address text is looked up again
   *  and any older coordinates are ignored. For a provider the address / city / province on their public page follow the text
   *  (derived from it, the way the profile page splits it). For a customer only the pin is kept; it is never public.
   *  Forgets what was remembered, so the next map load shows the new place. */
  async function providerMoved(userId, pin, text, { provider = true } = {}) {
    const id = pid(userId);
    // No pin (the typed address was still being looked up in the browser): look the new text up now, so a real pin is saved
    // and every server instance shows the new place, instead of leaving "address only" for later.
    if (!pin && text && provider) {
      const found = await Promise.race([geocodeText(text), sleep(8000).then(() => null)]).catch(() => null);
      if (found && validPoint(found)) pin = { lat: found.lat, lng: found.lng };
    }
    const parts = text && provider ? splitLocation(text) : null;
    savedPts.set(id, { v: pin ? { lat: pin.lat, lng: pin.lng } : { textOnly: true }, place: parts ? [parts.city, parts.province].filter(Boolean).join(', ') || null : placeOf(id), at: Date.now() });
    providerPts.delete(id);
    try {
      await rpc('api_provider_point_set', {
        p_provider: id, p_lat: pin ? pin.lat : null, p_lng: pin ? pin.lng : null,
        ...(parts ? { p_address: parts.address, p_city: parts.city, p_province: parts.province } : {})
      });
    } catch (e) { log.warn('api_provider_point_set failed (run migration_provider_points.sql); the new location is kept until the server restarts:', e.message); }
  }

  /** Every listed service. api_list_services answers one page at a time, so the pages are read until one adds nothing new
   *  (a provider beyond the first 100 services must still appear on the map). Remembered for 10 s. */
  function allServices(filters) {
    return memoized('nearby-all:' + JSON.stringify(filters), 10000, async () => {
      const seen = new Set(), items = [];
      for (let offset = 0, pages = 0; pages < 15; pages++) {
        const r = await rpc('api_list_services', { p_filters: { ...filters, limit: 100, offset } });
        const got = (r && r.items) || [];
        const fresh = got.filter(i => !seen.has(Number(i.id)));
        if (!fresh.length) break;
        fresh.forEach(i => seen.add(Number(i.id)));
        items.push(...fresh);
        offset += got.length;
      }
      return { items };
    });
  }

  /** Services within radiusKm of origin. matches = what the customer searched for, available = everything else nearby.
   *  providers = EVERY provider with a known location (inside the radius or not), for the map. */
  async function nearby({ origin, radiusKm = 10, q, category, maxPrice, minRating, unit, sort = 'distance', limit = 30 }) {
    const base = { sort: 'rating' };
    if (Number.isFinite(maxPrice)) base.maxPrice = maxPrice;
    if (Number.isFinite(minRating)) base.minRating = minRating;
    if (unit) base.unit = unit;
    const wantsMatch = !!(q || category);
    const [all, matched] = await Promise.all([
      allServices(base),
      wantsMatch ? allServices({ ...base, ...(q ? { q } : {}), ...(category ? { category } : {}) }) : null
    ]);
    const matchIds = new Set(matched ? (matched.items || []).map(i => Number(i.id)) : []);
    const items = new Map(), firstOf = new Map();
    for (const i of [...(all.items || []), ...(matched ? matched.items || [] : [])]) {
      items.set(Number(i.id), i);
      if (i.providerId && !firstOf.has(i.providerId)) firstOf.set(i.providerId, i);
    }
    const pts = new Map();
    await loadSaved([...firstOf.keys()].map(pid));     // all saved pins in one call, so each provider below does not ask on its own
    await Promise.all([...firstOf].map(async ([id, listed]) => {
      const pt = await Promise.race([providerPoint(id, listed), sleep(9000).then(() => undefined)]);
      if (pt) pts.set(id, pt);
    }));

    const n = v => Number(v) || 0;
    let unlocated = 0;
    const rows = [];
    for (const i of items.values()) {
      const pt = pts.get(i.providerId);
      if (!pt) { unlocated++; continue; }
      const km = haversineKm(origin, pt);
      // The map only ever gets the provider's area (about 1 km), never an exact address.
      rows.push({
        ...withoutCoords(i), id: Number(i.id), distanceKm: Math.round(km * 10) / 10, approx: !pt.exact,
        lat: roundArea(pt.lat), lng: roundArea(pt.lng), place: pt.place || null, match: matchIds.has(Number(i.id)), _km: km
      });
    }
    const order = {
      distance: (a, b) => a._km - b._km || n(b.rating) - n(a.rating),
      rating: (a, b) => n(b.rating) - n(a.rating) || a._km - b._km,
      price_asc: (a, b) => n(a.price) - n(b.price) || a._km - b._km
    }[sort] || ((a, b) => a._km - b._km);
    rows.sort(order);
    const clean = ({ _km, ...r }) => r;
    const inRange = rows.filter(r => r._km <= radiusKm);
    const matches = inRange.filter(r => r.match).slice(0, limit).map(clean);
    const available = inRange.filter(r => !r.match).slice(0, limit).map(clean);
    const closest = wantsMatch && !matches.length ? rows.filter(r => r.match).sort((a, b) => a._km - b._km)[0] : null;

    // One entry per provider for the map: where they are, how far, and what they offer.
    const byProvider = new Map();
    for (const r of [...rows].sort((a, b) => a._km - b._km)) {
      if (!r.providerId) continue;
      let p = byProvider.get(r.providerId);
      if (!p) {
        p = { id: r.providerId, name: r.provider, lat: r.lat, lng: r.lng, place: r.place, approx: r.approx, distanceKm: r.distanceKm, inRange: r._km <= radiusKm, services: [], _ratings: [] };
        byProvider.set(r.providerId, p);
      }
      p.services.push({ id: r.id, name: r.name, category: r.category, price: r.price, unit: r.unit, match: r.match });
      if (n(r.rating) > 0) p._ratings.push(n(r.rating));
    }
    const providers = [...byProvider.values()].map(({ _ratings, ...p }) => ({
      ...p, matched: p.services.some(s => s.match),
      rating: _ratings.length ? Math.round(_ratings.reduce((a, b) => a + b, 0) / _ratings.length * 10) / 10 : null
    }));
    return {
      origin: { lat: origin.lat, lng: origin.lng }, radiusKm, wantsMatch, matches, available, unlocated,
      providers, providerCount: firstOf.size, providersUnlocated: firstOf.size - pts.size,
      nearestOutside: closest ? { id: closest.id, name: closest.name, provider: closest.provider, distanceKm: closest.distanceKm } : null
    };
  }


  /* ------------------------------------------------------ provider schedules
     A provider's schedule is a rule ({mode:'weekly'|'dates'|'single', ...}) kept in providers.schedule (migration_schedule_services_tracking.sql).
     The page shows it as a short label and checks a hire date against it. Answers are cached for 30 s per provider. */
  const scheduleCache = new Map();
  const todayIn = tz => localNow(tz || cfg.timeZone).date;
  async function scheduleInfo(providerId) {
    const hit = scheduleCache.get(providerId);
    if (hit && Date.now() - hit.at < 30000) return hit.v;
    let v = null;
    try { v = await rpc('api_provider_schedule', { p_provider: providerId, p_today: todayIn() }); }
    catch (e) { log.warn('api_provider_schedule failed (run migration_schedule_services_tracking.sql):', e.message); }
    if (scheduleCache.size > 2000) scheduleCache.clear();
    scheduleCache.set(providerId, { at: Date.now(), v });
    return v;
  }
  const dropSchedule = providerId => scheduleCache.delete(providerId);
  /** Adds { schedule, availability: label } to a service or provider answer. A failure leaves the answer as it was. */
  async function withSchedule(obj, providerId) {
    if (!obj || !providerId) return obj;
    const info = await scheduleInfo(providerId);
    return info ? { ...obj, schedule: info.schedule, availability: info.label } : obj;
  }
  // The three old words that api_become_provider still understands; the exact rule is saved right after.
  const legacyWord = rule => {
    const d = rule && rule.mode === 'weekly' ? [...new Set((rule.days || []).map(Number))].sort().join(',') : '';
    return d === '1,2,3,4,5' ? 'Weekdays' : d === '0,6' ? 'Weekends' : 'Every day';
  };

  const tokenCache = new Map();
  const TOKEN_TTL = 20000;

  async function userFromToken(token) {
    const hit = tokenCache.get(token);
    if (hit && Date.now() - hit.at < TOKEN_TTL) return hit.user;
    const { data, error } = await db.auth.getUser(token);
    if (error || !data || !data.user) return null;
    const user = { id: data.user.id, email: data.user.email || '' };
    if (tokenCache.size > 2000) tokenCache.clear();
    tokenCache.set(token, { user, at: Date.now() });
    return user;
  }

  const bearer = req => {
    const h = req.headers.authorization || '';
    return /^Bearer\s+/i.test(h) ? h.replace(/^Bearer\s+/i, '').trim() : '';
  };


  const auth = (o = {}) => ah(async (req, res, next) => {
    const token = bearer(req);
    const user = token ? await userFromToken(token) : null;
    if (!user && !o.optional) throw new ApiError(401, 'unauthorized', 'Please log in to continue.');
    req.user = user;
    req.token = token;
    next();
  });

  // The admin idle timeout used to be remembered in this process's memory. On Vercel (or any host that runs several
  // instances) the next request often lands on a different instance, which had never seen the login, so a correct
  // email and password still ended in "session expired". The proof of recent activity is now a signed stamp that the
  // browser sends back in X-Admin-Stamp and that every response renews, so no instance needs to remember anything.
  const stampKey = crypto.createHmac('sha256', cfg.serviceKey).update('skilllink-admin-stamp-v1').digest();
  const stampSig = body => crypto.createHmac('sha256', stampKey).update(body).digest('base64url');
  const makeStamp = userId => { const body = `${userId}.${Date.now()}`; return `${body}.${stampSig(body)}`; };
  /** Milliseconds since the stamp was issued, or Infinity when it is missing, forged or belongs to someone else. */
  function stampAge(stamp, userId) {
    const m = /^([0-9a-f-]{36})\.(\d{10,16})\.([A-Za-z0-9_-]{43})$/i.exec(String(stamp || ''));
    if (!m || m[1].toLowerCase() !== String(userId).toLowerCase()) return Infinity;
    const want = Buffer.from(stampSig(`${m[1]}.${m[2]}`)), got = Buffer.from(m[3]);
    if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return Infinity;
    return Math.max(0, Date.now() - Number(m[2]));     // instances' clocks can differ by a moment
  }
  const requireAdmin = [
    auth(),
    (req, res, next) => adminLimiter(req, res, next),
    ah(async (req, res, next) => {
      if (!(await rpc('api_is_admin', { p_user: req.user.id }))) throw new ApiError(403, 'forbidden', 'Admin access required.');
      if (stampAge(req.headers['x-admin-stamp'], req.user.id) > cfg.adminIdleMs) {
        throw new ApiError(401, 'session_expired', 'Your admin session expired. Please sign in again.');
      }
      res.set('X-Admin-Stamp', makeStamp(req.user.id));          // activity renews the idle timer
      next();
    })
  ];

  const sessionOut = s => ({
    accessToken: s.access_token, refreshToken: s.refresh_token,
    expiresAt: s.expires_at || null, expiresIn: s.expires_in || null
  });

  // Returns the session on success and null when the email/password is simply wrong.
  // If Supabase itself is unreachable or rejects our key, that is not the person's fault:
  // log the real reason and say so instead of pretending the password was wrong.
  async function passwordLogin(email, password) {
    const { data, error } = await newAnon().auth.signInWithPassword({ email, password });
    if (!error && data && data.session) return data;
    const status = Number(error && error.status);
    const badCredentials = !error || (status >= 400 && status < 500 && status !== 429 && !/api key/i.test(error.message || ''));
    if (badCredentials) return null;
    log.error('sign-in service error:', (error.code || error.status || error.name || ''), error.message || error);
    throw new ApiError(503, 'unavailable', 'The sign-in service is not reachable right now. Please try again in a moment.');
  }

  // An account is the administrator when the database flags it, or when it is the ADMIN_EMAIL account. That one is flagged now,
  // so an account created, renamed or reset after the server booted is not refused for good.
  async function confirmAdmin(data) {
    let isAdmin = await rpc('api_is_admin', { p_user: data.user.id });
    if (!isAdmin && cfg.adminEmail && String(data.user.email || '').trim().toLowerCase() === cfg.adminEmail) {
      try { await rpc('api_set_admin', { p_user: data.user.id, p_value: true }); isAdmin = true; log.info(`admin flag applied to ${cfg.adminEmail} at sign-in`); }
      catch (e) { log.error('could not flag the ADMIN_EMAIL account as admin:', e.message); }
    }
    return !!isAdmin;
  }
  // What BOTH sign-in forms answer to an administrator: the session plus the signed stamp that starts the idle timer.
  async function adminSignInAnswer(data, res) {
    const adminStamp = makeStamp(data.user.id);
    // The audit entry is best effort: a logging problem must not lock out a correct admin login.
    try { await rpc('api_admin_log_event', { p_admin: data.user.id, p_text: 'Admin signed in' }); }
    catch (e) { log.warn('could not record the admin sign-in in the activity log:', e.message); }
    res.set('X-Admin-Stamp', adminStamp);
    return { admin: true, session: sessionOut(data.session), user: { id: data.user.id, email: data.user.email }, adminStamp, idleMinutes: cfg.adminIdleMs / 60000 };
  }



  const limiter = (windowMs, limit, extra = {}) => cfg.disableRateLimit
    ? (req, res, next) => next()
    : rateLimit({
      windowMs, limit, standardHeaders: 'draft-7', legacyHeaders: false,
      handler: (req, res) => res.status(429).json({ error: { code: 'rate_limited', message: 'Too many requests. Please slow down and try again shortly.' } }),
      ...extra
    });
  const byUser = req => (req.user ? `u:${req.user.id}` : ipKeyGenerator(req.ip));

  const apiLimiter = limiter(60000, 600);
  const authLimiter = limiter(15 * 60000, 30, { skipSuccessfulRequests: true });
  const signupLimiter = limiter(60 * 60000, 20);
  const uploadLimiter = limiter(60000, 20, { keyGenerator: byUser });
  const aiLimiter = limiter(60000, 20, { keyGenerator: byUser });
  const chatLimiter = limiter(60000, 60, { keyGenerator: byUser });
  const trackLimiter = limiter(60000, 180, { keyGenerator: byUser });
  const writeLimiter = limiter(60000, 120, { keyGenerator: byUser });
  const adminLimiter = limiter(60000, 120, { keyGenerator: byUser });
  const bookLimiter = limiter(60000, 10, { keyGenerator: byUser });

  // Per-ACCOUNT failed-login guard. The per-IP limiter alone is bypassed by rotating IPs;
  // this caps total guesses against one email no matter where they come from.
  const loginFails = new Map();
  const LOGIN_MAX = 10, LOGIN_WINDOW = 15 * 60000, LOGIN_LOCK = 10 * 60000;
  const loginGuard = {
    minutesLeft(email) { if (cfg.disableRateLimit) return 0; const r = loginFails.get(email); return r && r.lockUntil > Date.now() ? Math.ceil((r.lockUntil - Date.now()) / 60000) : 0; },
    fail(email) {
      const now = Date.now(); let r = loginFails.get(email);
      if (!r || now - r.first > LOGIN_WINDOW) r = { n: 0, first: now, lockUntil: 0 };
      if (++r.n >= LOGIN_MAX) { r.lockUntil = now + LOGIN_LOCK; r.n = 0; r.first = now; }
      loginFails.set(email, r);
      if (loginFails.size > 10000) loginFails.clear();
    },
    ok(email) { loginFails.delete(email); }
  };
  const lockedError = m => new ApiError(429, 'locked', `Too many failed attempts. Try again in ${m} minute${m === 1 ? '' : 's'}.`);



  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', cfg.trustProxy);

  // A fresh random nonce per response. Only <script> tags that carry it may run, so injected
  // markup (stored XSS) cannot execute even if some text slips past escaping. There are no inline
  // event-handler attributes in the app, so script-src-attr is simply 'none'.
  app.use((req, res, next) => { res.locals.nonce = crypto.randomBytes(16).toString('base64'); next(); });

  // unpkg.com is here only so DevTools can fetch the .map source-map files of Leaflet, Ionic and Lucide (without it the console fills with CSP errors).
  const connectSrc = ["'self'", 'https://nominatim.openstreetmap.org', 'https://unpkg.com', cfg.supabaseUrl, cfg.supabaseUrl.replace(/^http/, 'ws')];
  const imgSrc = ["'self'", 'data:', 'blob:', cfg.supabaseUrl, 'https://basemaps.cartocdn.com', 'https://*.basemaps.cartocdn.com', 'https://unpkg.com'];   // map tiles: CARTO Voyager (bare host for the keyed URL, wildcard for a-d subdomains)
  if (!cfg.disableCsp) {
    app.use(helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'", (req, res) => `'nonce-${res.locals.nonce}'`, 'https://unpkg.com'],
          'script-src-attr': ["'none'"],
          // Ionic and Leaflet set inline styles at runtime; styles cannot execute code.
          'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://unpkg.com'],
          'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
          'img-src': imgSrc,
          'connect-src': connectSrc,
          'frame-src': ["'self'", 'https://www.openstreetmap.org'],
          'object-src': ["'none'"],
          'base-uri': ["'self'"],
          'form-action': ["'self'"],
          'frame-ancestors': ["'self'"],
          'upgrade-insecure-requests': cfg.production ? [] : null
        }
      },
      crossOriginEmbedderPolicy: false,
      hsts: { maxAge: 63072000, includeSubDomains: true },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
    }));
  } else {
    app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false, referrerPolicy: { policy: 'strict-origin-when-cross-origin' } }));
  }
  app.use((req, res, next) => {
    res.set('Permissions-Policy', 'geolocation=(self), camera=(), microphone=(), payment=(), usb=(), interest-cohort=()');
    next();
  });
  if (cfg.corsOrigins.length) app.use('/api', cors({ origin: cfg.corsOrigins, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], exposedHeaders: ['X-Admin-Stamp'], maxAge: 600 }));

  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/') || req.path === '/api/health') return next();
    const t0 = Date.now();
    res.on('finish', () => { if (res.statusCode >= 500 || process.env.LOG_REQUESTS === '1') log.info(`${req.method} ${req.path} ${res.statusCode} ${Date.now() - t0}ms`); });
    next();
  });

  app.use('/api', express.json({ limit: '100kb' }));
  app.use('/api', apiLimiter);
  app.use('/api', (req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) res.on('finish', () => { if (res.statusCode < 400) memo.clear(); });
    next();
  });



  /* ------------------------------------------------ compression
     Text is sent as Brotli or gzip when the browser accepts it (the page alone used to be about 700 KB of plain text).
     Only responses sent through the helpers below are compressed, so the live-tracking stream is never touched. */
  const pickEncoding = req => { const a = String(req.headers['accept-encoding'] || ''); return /\bbr\b/.test(a) ? 'br' : /\bgzip\b/.test(a) ? 'gzip' : ''; };
  const compress = (enc, buf, quality) => new Promise((resolve, reject) => {
    const done = (err, out) => (err ? reject(err) : resolve(out));
    if (enc === 'br') zlib.brotliCompress(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: quality, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length } }, done);
    else zlib.gzip(buf, { level: quality > 6 ? 9 : 6 }, done);
  });
  /** JSON answers over 1 KB are compressed (the public service list can be a few hundred KB). */
  const gzipJson = (req, res, next) => {
    const enc = pickEncoding(req);
    if (!enc) return next();
    const plain = res.json.bind(res);
    res.json = body => {
      const raw = Buffer.from(JSON.stringify(body), 'utf8');
      if (raw.length < 1024) return plain(body);
      compress(enc, raw, 4).then(out => {
        res.vary('Accept-Encoding').set({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Encoding': enc }).send(out);
      }, () => plain(body));
      return res;
    };
    next();
  };
  async function sendHtml(req, res, html) {
    res.type('html').vary('Accept-Encoding');
    const raw = Buffer.from(html, 'utf8');
    const enc = raw.length > 1024 ? pickEncoding(req) : '';
    if (!enc) return res.send(raw);
    try { const out = await compress(enc, raw, 4); return res.set('Content-Encoding', enc).send(out); }
    catch { return res.send(raw); }
  }

  /* ------------------------------------------------ the page and its files
     The page (skillLink.html) contains its own styles and script. last.css and skillLink.js are linked with ?v=<hash of the file>, so browsers keep them for a year and fetch them
     again only when the file really changes. The shell itself is never cached because every response carries its own
     script nonce. */
  const ASSET_TYPES = { 'last.css': 'css', 'skillLink.js': 'js', 'skilllink.css': 'css', 'places.js': 'js' };
  const assetCache = new Map();
  function loadAsset(file) {
    const full = path.resolve(__dirname, '..', file);
    let st; try { st = fs.statSync(full); } catch { return null; }
    let a = assetCache.get(file);
    if (!a || a.mtime !== st.mtimeMs) {
      const raw = fs.readFileSync(full);
      a = { mtime: st.mtimeMs, raw, version: crypto.createHash('sha1').update(raw).digest('hex').slice(0, 10), enc: {} };
      assetCache.set(file, a);
    }
    return a;
  }
  const sendAsset = file => ah(async (req, res, next) => {
    const a = loadAsset(file);
    if (!a) return next();
    res.type(ASSET_TYPES[file]).vary('Accept-Encoding').set({
      'Cache-Control': qstr(req.query.v) === a.version ? 'public, max-age=31536000, immutable' : 'no-cache',
      ETag: `"${a.version}"`
    });
    const enc = a.raw.length > 1024 ? pickEncoding(req) : '';
    if (!enc) return res.send(a.raw);
    if (!a.enc[enc]) a.enc[enc] = compress(enc, a.raw, 9).catch(() => null);        // compressed once, then reused
    const out = await a.enc[enc];
    if (!out) return res.send(a.raw);
    res.set('Content-Encoding', enc).send(out);
  });

  const hostOk = h => /^[a-z0-9.-]+(:\d{1,5})?$/i.test(h || '');
  /** The public address of this site: SITE_URL when set, otherwise the address the visitor used. */
  const originFor = req => {
    if (cfg.siteUrl) return cfg.siteUrl;
    const host = hostOk(req.get('host')) ? req.get('host') : 'localhost';
    return `${cfg.production ? 'https' : req.protocol}://${host}`;
  };

  const page = { file: '', mtime: 0, text: '' };
  const sendApp = ah(async (req, res, next) => {
    const full = path.resolve(__dirname, '..', cfg.appHtml);
    let st; try { st = fs.statSync(full); } catch { return next(); }
    if (page.file !== full || page.mtime !== st.mtimeMs) { page.file = full; page.mtime = st.mtimeMs; page.text = fs.readFileSync(full, 'utf8'); }
    const origin = originFor(req);
    const html = page.text
      .replace(/@@SITE@@/g, () => origin)                                              // canonical, social and structured-data addresses
      .replace('<!--GUIDE_LIST-->', () => articles.landingList())                       // guide links in the page itself, for crawlers
      .replace(/(href|src)="\/(last\.css|skillLink\.js|skilllink\.css|places\.js)"/g, (m, attr, f) => { const a = loadAsset(f); return a ? `${attr}="/${f}?v=${a.version}"` : m; })
      .replace(/<script(?![^>]*\snonce=)/gi, `<script nonce="${res.locals.nonce}"`);
    res.set('Cache-Control', 'no-store');
    await sendHtml(req, res, html);
  });
  app.get(['/', '/index.html'], sendApp);
  app.get('/' + cfg.appHtml, sendApp);
  for (const f of Object.keys(ASSET_TYPES)) app.get('/' + f, sendAsset(f));

  /* ------------------------------------------------ guides, sitemap and files for search engines and AI readers */
  const guideCache = new Map();
  async function sendGuide(req, res, key, build) {
    const origin = originFor(req);
    const ck = origin + '|' + key;
    let template = guideCache.get(ck);
    if (!template) { template = build(origin); if (guideCache.size > 60) guideCache.clear(); guideCache.set(ck, template); }
    res.set('Cache-Control', 'public, max-age=300');
    await sendHtml(req, res, template.replace(/@@NONCE@@/g, res.locals.nonce));
  }
  app.get('/guides', (req, res, next) => sendGuide(req, res, 'index', o => articles.indexPage(o)).catch(next));
  app.get('/guides/:slug', (req, res, next) => {
    const a = articles.get(String(req.params.slug));
    if (!a) return res.status(404).set('Cache-Control', 'no-store').type('html').send(articles.notFoundPage());
    sendGuide(req, res, a.slug, o => articles.articlePage(a, o)).catch(next);
  });
  for (const key of articles.LEGAL_KEYS) app.get('/' + key, (req, res, next) => sendGuide(req, res, 'legal:' + key, o => articles.legalPage(key, o)).catch(next));
  const sendPlain = (type, build) => (req, res) => res.type(type).set('Cache-Control', 'public, max-age=3600').send(build(originFor(req)));
  app.get('/sitemap.xml', sendPlain('application/xml', articles.sitemap));
  app.get('/robots.txt', sendPlain('text/plain', articles.robots));
  app.get('/llms.txt', sendPlain('text/plain', articles.llms));
  app.get('/og-image.png', (req, res) => res.type('image/png').set('Cache-Control', 'public, max-age=86400').send(OG_IMAGE));
  app.get('/logo.svg', (req, res) => res.type('image/svg+xml').set('Cache-Control', 'public, max-age=86400').send(articles.LOGO_SVG));

  // Static assets. The project's public/ folder (next to the page) or backend/public, whichever exist:
  //   /images/x.jpg and /favicon.svg  (the way Vite and Vercel serve public/)   and   /public/images/x.jpg
  const staticOpts = { dotfiles: 'ignore', index: false, maxAge: cfg.production ? '7d' : 0 };
  for (const dir of [path.join(__dirname, 'public'), path.resolve(__dirname, '..', 'public')]) {
    if (!fs.existsSync(dir)) continue;
    app.use(express.static(dir, staticOpts));
    app.use('/public', express.static(dir, staticOpts));
  }



  app.get('/api/health', ah(async (req, res) => {
    if (cfg.production && !cfg.healthDetails) return res.json({ ok: true });
    const out = { ok: true, ai: gemini.status(), moderation: moderator.status() };
    if (qstr(req.query.probe) === '1' && moderator.probe) out.moderationProbe = await moderator.probe();      // one live Gemini call, cached for 30 s
    res.json(out);
  }));

  app.get('/api/config', gzipJson, ah(async (req, res) => {
    res.json({
      platformFee: state.platformFee,
      timeZone: cfg.timeZone,
      payMethods: gemini.PAY_METHODS,
      units: gemini.UNITS,
      availability: ['Weekdays', 'Weekends', 'Every day'],
      categories: await memoized('categories', 60000, () => rpc('api_list_categories')),
      lowRating: { max: state.lowMax, removeAt: state.removeAt },
      passwordMinLength: cfg.passwordMin,
      aiEnabled: gemini.isConfigured(),
      oauth: await oauthConfig(),
      payments: { online: true, simulated: true }       // GCash / Maya / card are a simulation: no money moves and no details are stored
    });
  }));

  app.get('/api/categories', ah(async (req, res) => res.json({ items: await memoized('categories', 60000, () => rpc('api_list_categories')) })));



  // Skills live in their own column (migration_skills_demand.sql). If that migration has not been run yet the profile
  // still loads, just without skills.
  async function profileSkills(userId) {
    try { const s = await rpc('api_profile_skills', { p_user: userId }); return Array.isArray(s) ? s : []; }
    catch (e) { log.warn('api_profile_skills failed (run migration_skills_demand.sql):', e.message); return []; }
  }
  /** The pin the person saved with their own profile address ({ lat, lng }), or null. Only ever sent back to its owner. */
  async function ownPin(userId) {
    const saved = await savedPointFor(pid(userId)).catch(() => null);
    return saved && !saved.textOnly ? { lat: saved.lat, lng: saved.lng } : null;
  }
  async function meWithSkills(userId, me) {
    return me && me.profile ? { ...me, profile: { ...me.profile, skills: await profileSkills(userId), pin: await ownPin(userId) } } : me;
  }

  async function sessionResponse(data) {
    const me = await meWithSkills(data.user.id, await rpc('api_me', { p_user: data.user.id }));
    return { session: sessionOut(data.session), user: { id: data.user.id, email: data.user.email }, me };
  }

  app.post('/api/auth/signup', signupLimiter, ah(async (req, res) => {
    const email = String(bodyOf(req).email || '').trim().toLowerCase();
    const password = String(bodyOf(req).password || '');
    if (!EMAIL_RE.test(email) || email.length > 254) throw new ApiError(422, 'invalid', 'Enter a valid email address.');
    if (password.length < cfg.passwordMin) throw new ApiError(422, 'invalid', `Password must be at least ${cfg.passwordMin} characters.`);
    if (password.length > 72) throw new ApiError(422, 'invalid', 'Password can be at most 72 characters.');
    if (weakPassword(password, email)) throw new ApiError(422, 'invalid', 'That password is too easy to guess. Use a longer one with a mix of letters and numbers or symbols, and not your email.');
    if (cfg.adminEmail && email === cfg.adminEmail) throw new ApiError(409, 'conflict', 'An account with this email already exists.');   // the admin account is never created from the client form

    const { data: created, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) {
      if (error.code === 'email_exists' || /already|registered|exists/i.test(error.message || '')) {
        throw new ApiError(409, 'conflict', 'An account with this email already exists.');
      }
      if (error.code === 'weak_password') throw new ApiError(422, 'invalid', error.message);
      log.error('signup failed:', error.code || '', error.message);
      throw new ApiError(500, 'server_error', 'Could not create your account. Please try again.');
    }
    await rpc('api_ensure_profile', { p_user: created.user.id, p_email: email });
    const data = await passwordLogin(email, password);
    if (!data) throw new ApiError(500, 'server_error', 'Your account was created. Please log in.');
    res.status(201).json(await sessionResponse(data));
  }));

  app.post('/api/auth/login', authLimiter, ah(async (req, res) => {
    const email = String(bodyOf(req).email || '').trim().toLowerCase();
    const password = String(bodyOf(req).password || '');
    if (!email || !password) throw new ApiError(422, 'invalid', 'Enter your email and password.');
    const wait = loginGuard.minutesLeft(email);
    if (wait) throw lockedError(wait);
    const data = await passwordLogin(email, password);
    if (!data) { loginGuard.fail(email); throw new ApiError(401, 'invalid_credentials', 'Incorrect email or password.'); }
    // The administrator may sign in on this form as well as on the admin form (/api/admin/login). The password was right, so
    // nothing is revealed to anyone else; the answer carries the admin session (admin: true) and the page opens the dashboard.
    // (Before, a right password here counted as a failed attempt, which could lock the admin out of both forms.)
    if (await confirmAdmin(data)) {
      loginGuard.ok(email);
      return res.json(await adminSignInAnswer(data, res));
    }
    loginGuard.ok(email);
    await rpc('api_ensure_profile', { p_user: data.user.id, p_email: data.user.email });
    res.json(await sessionResponse(data));
  }));

  /* ------------------------------------------------------------ forgot / reset password
     1. /forgot-password asks Supabase Auth to email a one-time link. The link opens this site with #access_token=...&type=recovery.
     2. The page shows a "new password" form and posts that token to /reset-password, which sets the password, ends every
        old session (including the recovery one, so the link works once) and signs the person in.
     Supabase must have: working email (Auth > SMTP; the built-in sender allows only a few emails an hour) and this site's address
     under Auth > URL Configuration > Redirect URLs. Administrators have no reset flow here (they have no "forgot password" link either). */
  const forgotLimiter = limiter(60 * 60000, 10);                       // counts every request, not only the failures
  const resetLimiter = limiter(15 * 60000, 20);
  const forgotSent = new Map();                                       // email -> when we last asked Supabase to send, so one address cannot be spammed
  const FORGOT_COOLDOWN = 60000;
  const siteUrlFor = req => {
    if (cfg.siteUrl) return cfg.siteUrl;
    const host = req.get('host');
    const origin = req.get('origin');
    if (origin && host && (() => { try { return new URL(origin).host === host; } catch { return false; } })()) return origin.replace(/\/+$/, '');
    return `${cfg.production ? 'https' : req.protocol}://${host}`;
  };
  async function isAdminAccount(userId, email) {
    if (cfg.adminEmail && String(email || '').trim().toLowerCase() === cfg.adminEmail) return true;
    try { return !!(await rpc('api_is_admin', { p_user: userId })); } catch { return false; }
  }
  const checkNewPassword = (password, email) => {
    if (password.length < cfg.passwordMin) throw new ApiError(422, 'invalid', `Password must be at least ${cfg.passwordMin} characters.`);
    if (password.length > 72) throw new ApiError(422, 'invalid', 'Password can be at most 72 characters.');
    if (weakPassword(password, email)) throw new ApiError(422, 'invalid', 'That password is too easy to guess. Use a longer one with a mix of letters and numbers or symbols, and not your email.');
  };

  app.post('/api/auth/forgot-password', forgotLimiter, ah(async (req, res) => {
    const email = String(bodyOf(req).email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 254) throw new ApiError(422, 'invalid', 'Enter a valid email address.');
    const answer = { ok: true, message: 'If an account exists for that email, we sent a link to reset the password. It can take a minute to arrive, so check your spam folder too.' };
    if (Date.now() - (forgotSent.get(email) || 0) < FORGOT_COOLDOWN) return res.json(answer);
    if (forgotSent.size > 5000) forgotSent.clear();
    forgotSent.set(email, Date.now());
    let id = null;
    try { id = await rpc('api_find_user_id', { p_email: email }); } catch (e) { log.warn('forgot-password lookup failed:', e.message); }
    if (id && !(await isAdminAccount(id, email))) {
      const { error } = await newAnon().auth.resetPasswordForEmail(email, { redirectTo: siteUrlFor(req) + '/' });
      if (error) {
        forgotSent.delete(email);
        log.error('password reset email failed:', error.code || error.status || '', error.message);
        if (Number(error.status) === 429 || /rate.?limit/i.test(error.message || '')) {
          throw new ApiError(429, 'rate_limited', 'A reset email was sent recently. Please wait a few minutes before asking for another.');
        }
        throw new ApiError(503, 'unavailable', 'We could not send the reset email right now. Please try again in a few minutes.');
      }
    }
    res.json(answer);
  }));

  app.post('/api/auth/reset-password', resetLimiter, ah(async (req, res) => {
    const token = String(bodyOf(req).accessToken || '');
    const password = String(bodyOf(req).password || '');
    const dead = new ApiError(401, 'invalid_link', 'This reset link has expired or was already used. Ask for a new one.');
    if (!token) throw dead;
    const { data, error } = await db.auth.getUser(token);
    if (error || !data || !data.user) throw dead;
    const user = data.user, email = String(user.email || '').trim().toLowerCase();
    if (await isAdminAccount(user.id, email)) throw dead;
    checkNewPassword(password, email);
    const { error: upErr } = await db.auth.admin.updateUserById(user.id, { password });
    if (upErr) {
      if (upErr.code === 'same_password') throw new ApiError(422, 'invalid', 'Choose a password you are not already using.');
      if (upErr.code === 'weak_password') throw new ApiError(422, 'invalid', upErr.message);
      log.error('password reset failed:', upErr.code || '', upErr.message);
      throw new ApiError(500, 'server_error', 'Could not change your password. Please try again.');
    }
    try { await db.auth.admin.signOut(token, 'global'); } catch { }          // every old session ends, and so does the link's own
    tokenCache.delete(token);
    const session = await passwordLogin(email, password);
    if (!session) throw new ApiError(500, 'server_error', 'Your password was changed. Please log in with it.');
    await rpc('api_ensure_profile', { p_user: user.id, p_email: email });
    res.json(await sessionResponse(session));
  }));

  app.post('/api/auth/refresh', authLimiter, ah(async (req, res) => {
    const refresh = String(bodyOf(req).refreshToken || '');
    if (!refresh) throw new ApiError(422, 'invalid', 'Missing refresh token.');
    const { data, error } = await newAnon().auth.refreshSession({ refresh_token: refresh });
    if (error || !data || !data.session) throw new ApiError(401, 'unauthorized', 'Your session expired. Please log in again.');
    res.json({ session: sessionOut(data.session), user: { id: data.user.id, email: data.user.email } });
  }));

  /* ------------------------------------------------ Google / Facebook sign-in
     The browser goes to Supabase Auth, Supabase talks to Google or Facebook and sends the browser back to the page with
     #refresh_token=... in the address fragment. The page posts that token to /api/auth/oauth/session, which swaps it for a
     normal SkillLink session, creates the profile on the first visit and answers in the same shape as /api/auth/login.
     Supabase Auth settings that must be on: the provider itself, and this site's address under Redirect URLs. */
  const OAUTH_PROVIDERS = ['google', 'facebook'];
  const oauthState = { at: 0, ttl: 60000, providers: null };

  /** Asks Supabase which social providers are switched on (one request at a time). null means it could not be read. */
  let oauthInflight = null;
  function refreshOauthProviders() {
    if (oauthInflight) return oauthInflight;
    oauthInflight = (async () => {
      let providers = null;
      try {
        const res = await fetch(`${cfg.supabaseUrl}/auth/v1/settings`, { headers: { apikey: cfg.anonKey }, signal: AbortSignal.timeout(4000) });
        if (res.ok) {
          const external = ((await res.json()) || {}).external;
          // only trust the answer if it has the expected shape; otherwise stay "unknown" and let the sign-in attempt decide
          if (external && typeof external === 'object') providers = Object.fromEntries(OAUTH_PROVIDERS.map(p => [p, !!external[p]]));
        } else log.warn(`could not read the Supabase auth settings (HTTP ${res.status}), so social sign-in buttons cannot be checked`);
      } catch (e) { log.warn('could not read the Supabase auth settings:', e.message || e); }
      Object.assign(oauthState, { at: Date.now(), ttl: providers ? 60000 : 15000, providers });
      return providers;
    })().finally(() => { oauthInflight = null; });
    return oauthInflight;
  }
  /** The answer is remembered for a minute. A stale answer is returned at once while a fresh one is fetched in the background,
   *  so /api/config (and with it the first page load) never waits on Supabase after the first call. */
  async function oauthProviders() {
    if (oauthState.at && Date.now() - oauthState.at < oauthState.ttl) return oauthState.providers;
    const fresh = refreshOauthProviders();
    if (oauthState.at) return oauthState.providers;
    return Promise.race([fresh, sleep(1500).then(() => null)]);       // very first call only, and never longer than 1.5 s
  }
  async function oauthConfig() {
    return { authorizeUrl: `${cfg.supabaseUrl}/auth/v1/authorize`, providers: await oauthProviders() };
  }

  const isFresh = user => { const t = Date.parse((user && user.created_at) || ''); return Number.isFinite(t) && Date.now() - t < 10 * 60000; };
  const AVATAR_HOSTS = /(^|\.)(googleusercontent\.com|fbsbx\.com|fbcdn\.net|facebook\.com)$/i;

  async function readLimited(res, max) {
    const chunks = []; let size = 0;
    for await (const c of res.body) { size += c.length; if (size > max) return null; chunks.push(c); }
    return Buffer.concat(chunks);
  }

  /** Copies the provider's profile picture into our own storage (the page's CSP only allows our own images). */
  async function importAvatar(userId, rawUrl) {
    let url; try { url = new URL(rawUrl); } catch { return; }
    if (url.protocol !== 'https:' || !AVATAR_HOSTS.test(url.hostname)) return;     // the address comes from a profile field: only known image hosts
    if (/googleusercontent\.com$/i.test(url.hostname)) url.href = url.href.replace(/=s\d+(-c)?$/, '=s256-c');
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(5000), headers: { Accept: 'image/*' } });
    if (!res.ok || !res.body || !AVATAR_HOSTS.test(new URL(res.url || url.href).hostname)) return;     // also check where redirects ended up
    if (Number(res.headers.get('content-length')) > MAX_IMAGE_BYTES) return;
    const buffer = await readLimited(res, MAX_IMAGE_BYTES);
    if (!buffer) return;
    const [objectPath] = await storeImages([{ buffer }], PUBLIC_BUCKET, `avatars/${userId}`);
    await rpc('api_set_avatar', { p_user: userId, p_url: publicUrl(objectPath) });
  }

  /** First sign-in only: use the name and picture from Google / Facebook if the profile has none. Never blocks the sign-in. */
  async function seedProfileFromProvider(user, email) {
    try {
      if (!isFresh(user)) return;
      const identity = (user.identities || []).find(i => OAUTH_PROVIDERS.includes(i.provider));
      const d = (identity && identity.identity_data) || {};         // provider-supplied, unlike user_metadata which the user can edit
      const profile = ((await rpc('api_me', { p_user: user.id })) || {}).profile || {};
      const name = String(d.full_name || d.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      const current = String(profile.name || '').trim().toLowerCase();
      if (name && (!current || current === email.split('@')[0])) await rpc('api_update_profile', { p_user: user.id, p_patch: { name } });
      const picture = d.avatar_url || (typeof d.picture === 'string' ? d.picture : d.picture && d.picture.data && d.picture.data.url);
      if (picture && !profile.avatar) await importAvatar(user.id, String(picture));
    } catch (e) { log.warn('could not copy the profile details from the sign-in provider:', e.message || e); }
  }

  app.post('/api/auth/oauth/session', authLimiter, ah(async (req, res) => {
    const refresh = String(bodyOf(req).refreshToken || '');
    if (!refresh) throw new ApiError(422, 'invalid', 'Missing sign-in token.');
    const { data, error } = await newAnon().auth.refreshSession({ refresh_token: refresh });
    if (error || !data || !data.session || !data.user) throw new ApiError(401, 'unauthorized', 'That sign-in link is no longer valid. Please try again.');
    const user = data.user;
    const email = String(user.email || '').trim().toLowerCase();
    if (!email || !EMAIL_RE.test(email)) {
      // Some Facebook accounts have no email address. SkillLink needs one, so remove the account that was just created.
      if (isFresh(user)) await db.auth.admin.deleteUser(user.id).catch(() => { });
      throw new ApiError(422, 'invalid', 'That account did not share an email address, so SkillLink cannot sign you in with it. Use another sign-in method.');
    }
    if (await isAdminAccount(user.id, email)) throw new ApiError(401, 'unauthorized', 'That sign-in could not be completed. Use another account.');
    await rpc('api_ensure_profile', { p_user: user.id, p_email: email });
    await seedProfileFromProvider(user, email);
    res.json(await sessionResponse(data));
  }));

  app.post('/api/auth/logout', auth({ optional: true }), ah(async (req, res) => {
    if (req.token) {
      tokenCache.delete(req.token);
      try { await db.auth.admin.signOut(req.token, 'local'); } catch { }
    }
    res.json({ ok: true });
  }));



  const attempts = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, v] of attempts) if (v.lockUntil < now && now - (v.at || 0) > cfg.adminLockMs) attempts.delete(k); }, 60000).unref();

  app.post('/api/admin/login', authLimiter, ah(async (req, res) => {
    const email = String(bodyOf(req).email || '').trim().toLowerCase();
    const password = String(bodyOf(req).password || '');
    const key = `${req.ip}|${email}`;
    const rec = attempts.get(key) || { n: 0, lockUntil: 0 };

    if (rec.lockUntil > Date.now()) {
      const mins = Math.ceil((rec.lockUntil - Date.now()) / 60000);
      throw new ApiError(429, 'locked', `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`);
    }
    if (!email || !password) throw new ApiError(422, 'invalid', 'Enter your email and password.');
    const wait = loginGuard.minutesLeft(email);
    if (wait) throw lockedError(wait);

    const data = await passwordLogin(email, password);
    const isAdmin = data ? await confirmAdmin(data) : false;
    if (!data || !isAdmin) {
      rec.n += 1; rec.at = Date.now();
      // The password was right but the account is not an admin: say so, because "incorrect password" would be false.
      let status = data ? 403 : 401, code = data ? 'forbidden' : 'invalid_credentials';
      let message = data
        ? 'This account does not have admin access.'
        : `Incorrect email or password. ${Math.max(0, cfg.adminMaxAttempts - rec.n)} tries left.`;
      if (data) log.warn(cfg.adminEmail
        ? `admin sign-in refused: ${email} has the right password but is not the ADMIN_EMAIL account (${cfg.adminEmail}).`
        : `admin sign-in refused: ${email} has the right password but ADMIN_EMAIL is not set, so nobody is flagged as admin. Set ADMIN_EMAIL in .env (next to the backend folder) and restart.`);
      if (rec.n >= cfg.adminMaxAttempts) { rec.lockUntil = Date.now() + cfg.adminLockMs; rec.n = 0; status = 429; code = 'locked'; message = `Too many failed attempts. Locked for ${Math.round(cfg.adminLockMs / 60000)} minutes.`; }
      attempts.set(key, rec);
      loginGuard.fail(email);
      throw new ApiError(status, code, message);
    }
    attempts.delete(key);
    loginGuard.ok(email);
    res.json(await adminSignInAnswer(data, res));
  }));

  app.post('/api/admin/logout', requireAdmin, ah(async (req, res) => {
    try { await rpc('api_admin_log_event', { p_admin: req.user.id, p_text: 'Admin signed out' }); }
    catch (e) { log.warn('could not record the admin sign-out in the activity log:', e.message); }
    tokenCache.delete(req.token);
    try { await db.auth.admin.signOut(req.token, 'local'); } catch { }
    res.json({ ok: true });
  }));



  app.get('/api/me', auth(), ah(async (req, res) => res.json(await meWithSkills(req.user.id, await rpc('api_me', { p_user: req.user.id })))));

  app.patch('/api/me', auth(), writeLimiter, ah(async (req, res) => {
    const patch = pick(bodyOf(req), ['name', 'age', 'contact', 'location', 'bio']);
    const email = bodyOf(req).email === undefined ? null : String(bodyOf(req).email).trim().toLowerCase();
    if (email !== null && (!EMAIL_RE.test(email) || email.length > 254)) throw new ApiError(422, 'invalid', 'Enter a valid email address.');

    const before = await rpc('api_me', { p_user: req.user.id });
    let profile = before.profile;
    if (Object.keys(patch).length) profile = await rpc('api_update_profile', { p_user: req.user.id, p_patch: patch });
    // The map in the profile sends the pin with the address. Only providers appear on the public map, so only they keep a pin.
    if (patch.location !== undefined) {
      const isProvider = await rpc('api_is_provider', { p_user: req.user.id }).catch(() => false);
      await providerMoved(req.user.id, pinFrom(bodyOf(req)), patch.location, { provider: !!isProvider });
    }
    if (bodyOf(req).skills !== undefined) {
      await rpc('api_set_profile_skills', { p_user: req.user.id, p_skills: toStringList(bodyOf(req).skills).slice(0, 30) });
    }

    if (email !== null && email !== before.profile.email.toLowerCase()) {
      const { error } = await db.auth.admin.updateUserById(req.user.id, { email, email_confirm: true });
      if (error) {
        if (/already|registered|exists/i.test(error.message || '') || error.code === 'email_exists') throw new ApiError(409, 'conflict', 'That email is already in use.');
        log.error('email change failed:', error.code || '', error.message);
        throw new ApiError(500, 'server_error', 'Could not change your email. Please try again.');
      }
      try {
        profile = await rpc('api_update_profile', { p_user: req.user.id, p_patch: { email } });
      } catch (e) {
        await db.auth.admin.updateUserById(req.user.id, { email: before.profile.email, email_confirm: true }).catch(() => { });
        throw e;
      }
      tokenCache.delete(req.token);
    }
    res.json({ profile: { ...profile, skills: await profileSkills(req.user.id), pin: await ownPin(req.user.id) } });
  }));



  const uploader = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_IMAGE_BYTES, files: 4, fields: 4, parts: 12 } });
  const receive = (mw) => (req, res, next) => mw(req, res, err => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return next(new ApiError(413, 'too_large', 'Each image can be at most 5 MB.'));
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') return next(new ApiError(422, 'invalid', 'You can upload up to 4 images.'));
    return next(new ApiError(400, 'invalid', 'The upload could not be read.'));
  });

  async function storeImages(files, bucket, prefix) {
    const out = [];
    for (const f of files) {
      const type = sniffImage(f.buffer);
      if (!type) throw new ApiError(415, 'unsupported_media', 'Only JPG, PNG, GIF or WebP images are allowed.');
      const objectPath = `${prefix}/${randomUUID()}.${type.ext}`;
      const { error } = await db.storage.from(bucket).upload(objectPath, f.buffer, { contentType: type.mime, upsert: false, cacheControl: '31536000' });
      if (error) { log.error('upload failed:', error.message); throw new ApiError(500, 'server_error', 'Could not save the image. Please try again.'); }
      out.push(objectPath);
    }
    return out;
  }

  const publicUrl = objectPath => db.storage.from(PUBLIC_BUCKET).getPublicUrl(objectPath).data.publicUrl;
  const publicPrefix = `${cfg.supabaseUrl}/storage/v1/object/public/${PUBLIC_BUCKET}/`;


  function ownedPublicUrls(list, userId, folder = 'reviews') {
    const urls = toStringList(list);
    if (urls.length > 4) throw new ApiError(422, 'invalid', 'You can attach up to 4 images.');
    for (const u of urls) {
      if (!u.startsWith(`${publicPrefix}${folder}/${userId}/`) || u.includes('..') || /[\s"'<>]/.test(u)) {
        throw new ApiError(422, 'invalid', 'One of the images was not uploaded through SkillLink.');
      }
    }
    return urls;
  }

  app.put('/api/me/avatar', auth(), uploadLimiter, receive(uploader.single('image')), ah(async (req, res) => {
    if (!req.file) throw new ApiError(422, 'invalid', 'Choose an image.');
    const [objectPath] = await storeImages([req.file], PUBLIC_BUCKET, `avatars/${req.user.id}`);
    const before = await rpc('api_me', { p_user: req.user.id });
    const profile = await rpc('api_set_avatar', { p_user: req.user.id, p_url: publicUrl(objectPath) });
    const old = before.profile.avatar;
    if (old && old.startsWith(`${publicPrefix}avatars/${req.user.id}/`)) {
      db.storage.from(PUBLIC_BUCKET).remove([old.slice(publicPrefix.length)]).catch(() => { });
    }
    res.json({ profile });
  }));

  app.delete('/api/me/avatar', auth(), ah(async (req, res) => {
    const before = await rpc('api_me', { p_user: req.user.id });
    const profile = await rpc('api_set_avatar', { p_user: req.user.id, p_url: null });
    const old = before.profile.avatar;
    if (old && old.startsWith(`${publicPrefix}avatars/${req.user.id}/`)) {
      db.storage.from(PUBLIC_BUCKET).remove([old.slice(publicPrefix.length)]).catch(() => { });
    }
    res.json({ profile });
  }));

  app.post('/api/uploads/review', auth(), uploadLimiter, receive(uploader.array('images', 4)), ah(async (req, res) => {
    if (!req.files || !req.files.length) throw new ApiError(422, 'invalid', 'Choose at least one image.');
    const paths = await storeImages(req.files, PUBLIC_BUCKET, `reviews/${req.user.id}`);
    res.status(201).json({ urls: paths.map(publicUrl) });
  }));

  app.post('/api/uploads/chat', auth(), uploadLimiter, receive(uploader.array('images', 4)), ah(async (req, res) => {
    if (!req.files || !req.files.length) throw new ApiError(422, 'invalid', 'Choose at least one image.');
    const paths = await storeImages(req.files, PUBLIC_BUCKET, `chat/${req.user.id}`);
    res.status(201).json({ urls: paths.map(publicUrl) });
  }));

  app.post('/api/uploads/evidence', auth(), uploadLimiter, receive(uploader.array('images', 4)), ah(async (req, res) => {
    if (!req.files || !req.files.length) throw new ApiError(422, 'invalid', 'Add at least one photo or screenshot as evidence.');
    const paths = await storeImages(req.files, EVIDENCE_BUCKET, `reports/${req.user.id}`);
    res.status(201).json({ paths });
  }));

  /* ------------------------------------------------------------- directory */

  app.get('/api/services', gzipJson, auth({ optional: true }), ah(async (req, res) => {
    const q = req.query;
    const filters = {};
    for (const k of ['category', 'q', 'unit', 'sort']) if (qstr(q[k])) filters[k] = qstr(q[k]).slice(0, 120);
    for (const k of ['maxPrice', 'minRating', 'limit', 'offset']) {
      const v = qstr(q[k]);
      if (v !== undefined && v !== '') { if (!Number.isFinite(Number(v))) throw new ApiError(422, 'invalid', `${k} must be a number.`); filters[k] = Number(v); }
    }
    if (qstr(q.providerId)) filters.providerId = uuidParam(qstr(q.providerId));
    // the list does not depend on who is asking, so one answer can serve everyone for a few seconds
    res.json(await memoized('services:' + JSON.stringify(filters), 10000, () => rpc('api_list_services', { p_filters: filters })));
  }));

  const nearbyLimiter = limiter(60000, 30, { keyGenerator: byUser });
  // Must be registered before /api/services/:id
  app.get('/api/services/nearby', auth({ optional: true }), nearbyLimiter, ah(async (req, res) => {
    const q = req.query;
    const pt = { lat: Number(qstr(q.lat)), lng: Number(qstr(q.lng)) };
    if (!validPoint(pt)) throw new ApiError(422, 'invalid', 'Your location is not valid.');
    const num = k => { const v = qstr(q[k]); return v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined; };
    const text = k => (qstr(q[k]) || '').trim().slice(0, 120) || undefined;
    res.json(await nearby({
      origin: pt, radiusKm: Math.min(20100, Math.max(1, num('radiusKm') || 10)),      // 20100 km = anywhere on Earth
      q: text('q'), category: text('category'), unit: text('unit'), maxPrice: num('maxPrice'), minRating: num('minRating')
    }));
  }));

  app.get('/api/services/:id', auth({ optional: true }), ah(async (req, res) => {
    const id = idParam(req.params.id);
    const raw = await rpc('api_get_service', { p_id: id, p_viewer: req.user ? req.user.id : null });
    const svc = await withSchedule(raw, raw && raw.providerId);
    if (!req.user || svc.isOwn) return res.json({ ...svc, pendingReviews: [] });
    // Every finished hire without a rating + review becomes one entry in pendingReviews. A hire stays "hired" only while
    // it is ongoing, so the Hire button comes back as soon as the job is complete.
    let st;
    try { st = await rpc('api_review_viewer_state', { p_user: req.user.id, p_service: id }); }
    catch (e) { log.warn('api_review_viewer_state is missing or failed (run migration_reviews_chat.sql):', e.message); return res.json({ ...svc, pendingReviews: [] }); }
    const mine = new Set((st.mine || []).map(String));
    res.json({
      ...svc, hired: !!st.ongoing, pendingReviews: st.pending || [],
      reviewList: (svc.reviewList || []).map(r => ({ ...r, mine: mine.has(String(r.id)) }))
    });
  }));

  app.get('/api/providers/:id', auth({ optional: true }), ah(async (req, res) => {
    const id = uuidParam(req.params.id);
    const out = await rpc('api_get_provider', { p_id: id, p_viewer: req.user ? req.user.id : null });
    // the skills on the provider's profile come first, then the ones listed on their services (no duplicates)
    const seen = new Set(), skills = [];
    for (const s of [...(await profileSkills(id)), ...(Array.isArray(out.skills) ? out.skills : [])]) {
      const k = String(s).trim().toLowerCase();
      if (k && !seen.has(k)) { seen.add(k); skills.push(String(s).trim()); }
    }
    res.json({ ...(await withSchedule(out, id)), skills });
  }));

  // Is the provider free on this day? Asked when someone presses Hire, before any payment step.
  app.get('/api/services/:id/availability', auth({ optional: true }), ah(async (req, res) => {
    const id = idParam(req.params.id);
    const date = qstr(req.query.date) || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ApiError(422, 'invalid', 'Choose a valid date.');
    res.json(await rpc('api_check_availability', { p_service: id, p_date: date, p_today: todayIn() }));
  }));

  /* ------------------------------------------------------------------ cart */

  app.get('/api/cart', auth(), ah(async (req, res) => res.json(await rpc('api_cart_list', { p_user: req.user.id }))));
  app.post('/api/cart', auth(), writeLimiter, ah(async (req, res) => {
    res.status(201).json(await rpc('api_cart_add', { p_user: req.user.id, p_service: idParam(bodyOf(req).serviceId) }));
  }));
  app.delete('/api/cart/:serviceId', auth(), writeLimiter, ah(async (req, res) => {
    res.json(await rpc('api_cart_remove', { p_user: req.user.id, p_service: idParam(req.params.serviceId) }));
  }));

  /* -------------------------------------------------------- service requests */

  app.post('/api/service-requests', auth(), writeLimiter, ah(async (req, res) => {
    const data = pick(bodyOf(req), ['name', 'category', 'budget', 'location', 'description']);
    res.status(201).json(await rpc('api_create_request', { p_user: req.user.id, p_data: data }));
  }));

  /* ------------------------------------------------------ provider dashboard */

  app.post('/api/provider/register', auth(), writeLimiter, ah(async (req, res) => {
    const data = pick(bodyOf(req), ['fullName', 'contact', 'email', 'availability', 'address', 'city', 'province', 'lat', 'lng', 'about']);
    // The schedule the form builds (days of the week / specific dates / one day) is checked BEFORE anything is created.
    let rule = null;
    if (bodyOf(req).schedule !== undefined) {
      rule = await rpc('sl_schedule_clean', { p_rule: bodyOf(req).schedule, p_today: todayIn() });
      data.availability = legacyWord(rule);
    }
    const out = await rpc('api_become_provider', { p_user: req.user.id, p_data: data });
    const regPin = pinFrom(data);
    if (regPin) await providerMoved(req.user.id, regPin);
    else providerPts.delete(pid(req.user.id));
    let scheduleError = '';
    if (out.created && rule) {
      try { await rpc('api_set_provider_schedule', { p_user: req.user.id, p_rule: rule, p_today: todayIn() }); dropSchedule(req.user.id); }
      catch (e) { scheduleError = e.message; log.warn('could not save the schedule at registration:', e.message); }
    }
    // Skills go on the person's profile, so they show there as well as on the provider page. A problem here never undoes the profile.
    let skillsError = '';
    if (out.created && bodyOf(req).skills !== undefined) {
      try { await rpc('api_set_profile_skills', { p_user: req.user.id, p_skills: toStringList(bodyOf(req).skills).slice(0, 30) }); }
      catch (e) { skillsError = e.message; log.warn('could not save skills at registration:', e.message); }
    }
    // Payment details are optional. A bad one never undoes the profile; it is reported so the provider can fix it later.
    const paymentErrors = {};
    const given = bodyOf(req).paymentMethods;
    if (given && typeof given === 'object') {
      for (const m of PAYMENT_KINDS) {
        if (!given[m] || typeof given[m] !== 'object') continue;
        try { await savePaymentMethod(req.user.id, m, given[m]); } catch (e) { paymentErrors[m] = e.message; }
      }
    }
    const extra = { ...(Object.keys(paymentErrors).length ? { paymentErrors } : {}), ...(skillsError ? { skillsError } : {}), ...(scheduleError ? { scheduleError } : {}) };
    res.status(out.created ? 201 : 200).json(Object.keys(extra).length ? { ...out, ...extra } : out);
  }));

  /* GCash / Maya / card details a provider keeps for online payments (not in use yet).
     The browser only ever gets the last 4 digits back, and the security code (CVV/CVC) is refused outright. */
  const PAYMENT_KINDS = ['gcash', 'maya', 'card'];
  async function savePaymentMethod(userId, method, b) {
    if (!PAYMENT_KINDS.includes(method)) throw new ApiError(400, 'invalid', 'Choose GCash, Maya or card.');
    if (['cvv', 'cvc', 'securityCode', 'cardCvv'].some(k => b[k] !== undefined)) {
      throw new ApiError(422, 'invalid', 'Do not enter the security code (CVV/CVC). SkillLink never asks for or stores it.');
    }
    const text = v => (typeof v === 'string' || typeof v === 'number') ? String(v).slice(0, 60) : '';
    return rpc('api_provider_save_payment_method', {
      p_user: userId, p_method: method,
      p_data: { accountName: text(b.accountName), number: text(b.number), bankName: text(b.bankName), expiry: text(b.expiry) }
    });
  }
  app.get('/api/provider/payment-methods', auth(), ah(async (req, res) =>
    res.json({ items: await rpc('api_provider_payment_methods', { p_user: req.user.id }) })));
  app.put('/api/provider/payment-methods/:method', auth(), writeLimiter, ah(async (req, res) =>
    res.json(await savePaymentMethod(req.user.id, req.params.method, bodyOf(req)))));
  app.delete('/api/provider/payment-methods/:method', auth(), writeLimiter, ah(async (req, res) => {
    if (!PAYMENT_KINDS.includes(req.params.method)) throw new ApiError(400, 'invalid', 'Choose GCash, Maya or card.');
    res.json(await rpc('api_provider_delete_payment_method', { p_user: req.user.id, p_method: req.params.method }));
  }));

  app.get('/api/provider/schedule', auth(), ah(async (req, res) => {
    if (!(await rpc('api_is_provider', { p_user: req.user.id }))) throw new ApiError(403, 'forbidden', 'Become a provider first.');
    res.json(await rpc('api_provider_schedule', { p_provider: req.user.id, p_today: todayIn() }));
  }));
  app.put('/api/provider/schedule', auth(), writeLimiter, ah(async (req, res) => {
    const out = await rpc('api_set_provider_schedule', { p_user: req.user.id, p_rule: bodyOf(req).schedule, p_today: todayIn() });
    dropSchedule(req.user.id);
    res.json(out);
  }));

  // Every requested service with its count, and the totals. If the newer api_demand_all / api_demand_totals functions are missing
  // or failing, the older api_demand ranking is used instead, so the in-demand list never silently goes blank.
  async function demandAll(limit) {
    try {
      const [items, totals] = await Promise.all([rpc('api_demand_all', { p_limit: limit }), rpc('api_demand_totals')]);
      return { items: items || [], totals: totals || {} };
    } catch (e) {
      log.warn('api_demand_all failed, falling back to api_demand (run migration_skills_demand.sql):', e.message);
      const items = (await rpc('api_demand', { p_limit: 500 })) || [];
      return { items: items.slice(0, limit), totals: { services: items.length, requests: items.reduce((n, i) => n + (Number(i.count) || 0), 0) } };
    }
  }

  app.get('/api/provider/dashboard', auth(), ah(async (req, res) => {
    const d = await rpc('api_provider_dashboard', { p_user: req.user.id });
    // The top 5 and the totals come from the same query as the "view all" page, so the numbers always match.
    try {
      const { items, totals } = await demandAll(5);
      d.demand = items; d.demandTotals = totals;
    } catch (e) { log.warn('in-demand services could not be loaded, using the dashboard\'s own ranking:', e.message); }
    res.json(d);
  }));
  app.get('/api/provider/demand', auth(), ah(async (req, res) => {
    if (!(await rpc('api_is_provider', { p_user: req.user.id }))) throw new ApiError(403, 'forbidden', 'Become a provider first.');
    res.json({ items: await rpc('api_demand', { p_limit: 5 }) });
  }));
  // Every service customers have requested (from the Request a service form), with how many times each was asked for.
  app.get('/api/provider/demand/all', auth(), ah(async (req, res) => {
    if (!(await rpc('api_is_provider', { p_user: req.user.id }))) throw new ApiError(403, 'forbidden', 'Become a provider first.');
    res.json(await demandAll(500));
  }));

  const serviceBody = req => ({ ...pick(bodyOf(req), ['name', 'category', 'price', 'unit', 'description']), skills: toStringList(bodyOf(req).skills) });

  app.post('/api/provider/services', auth(), writeLimiter, ah(async (req, res) => {
    res.status(201).json(await rpc('api_provider_save_service', { p_user: req.user.id, p_id: null, p_data: serviceBody(req) }));
  }));
  app.put('/api/provider/services/:id', auth(), writeLimiter, ah(async (req, res) => {
    res.json(await rpc('api_provider_save_service', { p_user: req.user.id, p_id: idParam(req.params.id), p_data: serviceBody(req) }));
  }));
  app.delete('/api/provider/services/:id', auth(), writeLimiter, ah(async (req, res) => {
    res.json(await rpc('api_provider_delete_service', { p_user: req.user.id, p_id: idParam(req.params.id) }));
  }));
  app.get('/api/provider/services/:id/reviews', auth(), ah(async (req, res) => {
    res.json(await rpc('api_provider_service_reviews', { p_user: req.user.id, p_service: idParam(req.params.id) }));
  }));
  app.post('/api/provider/reviews/:id/reply', auth(), writeLimiter, ah(async (req, res) => {
    const text = typeof bodyOf(req).text === 'string' ? bodyOf(req).text : '';
    await moderate(req, text, 'reply');
    res.status(201).json(await rpc('api_provider_reply', { p_user: req.user.id, p_review: idParam(req.params.id), p_text: text }));
  }));

  app.get('/api/provider/bookings', auth(), ah(async (req, res) => res.json({ items: await rpc('api_provider_bookings', { p_user: req.user.id }) })));

  /** The provider's phone posts its position while on the way. */
  app.post('/api/provider/bookings/:id/location', auth(), trackLimiter, ah(async (req, res) => {
    const b = bodyOf(req);
    const lat = Number(b.lat), lng = Number(b.lng), speed = b.speed === undefined || b.speed === null ? 0 : Number(b.speed);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      throw new ApiError(422, 'invalid', 'Location is not valid.');
    }
    const id = uuidParam(req.params.id);
    await rpc('api_post_location', { p_user: req.user.id, p_booking: id, p_lat: lat, p_lng: lng, p_speed: Number.isFinite(speed) ? Math.max(0, Math.min(speed, 250)) : 0 });
    bus.emit(`track:${id}`);
    res.json({ ok: true });
  }));

  /* -------------------------------------------------------------- bookings */

  const ONLINE_METHODS = ['gcash', 'maya', 'card'];
  const CARD_KEYS = ['number', 'cardNumber', 'card_number', 'pan', 'cvc', 'cvv', 'exp', 'expiry', 'expiryDate', 'last4',
    'cardholder', 'holderName', 'accountName', 'accountNumber', 'mobile', 'mobileNumber', 'pin', 'mpin', 'otp'];

  /** The booking fields a page sends, cleaned up and with the readable "when" label and the time zone added. Shared by bookings and reservation requests. */
  function bookingData(b) {
    // Card details must never pass through (or be stored by) SkillLink.
    if (CARD_KEYS.some(k => b[k] !== undefined) || (b.card && typeof b.card === 'object')) {
      throw new ApiError(422, 'invalid', 'Do not send card details to SkillLink.');
    }
    // GCash, Maya and card are a SIMULATION: the browser shows a form, nobody is charged, and the form's contents are never
    // sent here. Only the chosen method is stored, so the booking is recorded as paid online and held until it is finished.
    const data = pick(b, ['serviceId', 'location', 'date', 'time', 'qty', 'method', 'lat', 'lng']);
    const tz = typeof b.timezone === 'string' && validTimeZone(b.timezone) ? b.timezone : cfg.timeZone;
    if (typeof data.date === 'string' && typeof data.time === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.date) && /^\d{2}:\d{2}$/.test(data.time)) {
      data.whenLabel = whenLabel(data.date, data.time);
    }
    data.tz = tz;
    return data;
  }

  /** Creates the real booking. Only called when a provider ACCEPTS a request, never straight from a customer. */
  async function createBookingFor(userId, b) {
    return rpc('api_create_booking', { p_user: userId, p_data: bookingData(b) });
  }
  /** Every hire starts here: a request the provider accepts or declines. */
  async function createRequestFor(userId, b) {
    const data = bookingData(b);
    return rpc('api_create_booking_request', { p_user: userId, p_data: data, p_today: localNow(data.tz).date });
  }

  // A customer can no longer create a booking directly: hiring starts with a request (below) and the provider accepts it.
  app.post('/api/bookings', auth(), ah(async () => {
    throw new ApiError(409, 'use_requests', 'Hiring now starts with a request. Send a request and the provider accepts or declines it; once accepted, the job appears under Services I hired.');
  }));

  /* ------------------------------------------------------------ service requests
     Nothing is booked automatically. The customer sends a request for a service; the provider accepts or declines it.
     Accepting creates a normal booking (api_create_booking); nothing is booked or charged before that. A request for a day the
     provider does not work is flagged for them, and they may still accept it. */
  app.post('/api/booking-requests', auth(), bookLimiter, ah(async (req, res) => {
    res.status(201).json(await createRequestFor(req.user.id, bodyOf(req)));
  }));
  app.get('/api/booking-requests', auth(), ah(async (req, res) =>
    res.json({ items: await rpc('api_my_booking_requests', { p_user: req.user.id, p_today: todayIn() }) })));
  app.post('/api/booking-requests/:id/cancel', auth(), writeLimiter, ah(async (req, res) =>
    res.json(await rpc('api_cancel_booking_request', { p_user: req.user.id, p_id: uuidParam(req.params.id) }))));

  app.get('/api/provider/booking-requests', auth(), ah(async (req, res) =>
    res.json({ items: await rpc('api_provider_booking_requests', { p_user: req.user.id, p_today: todayIn() }) })));
  app.post('/api/provider/booking-requests/:id/approve', auth(), bookLimiter, ah(async (req, res) => {
    const id = uuidParam(req.params.id);
    const claim = await rpc('api_claim_booking_request', { p_user: req.user.id, p_id: id, p_today: todayIn() });   // atomic: a double click books once
    const payload = { ...claim.payload, timezone: claim.payload.tz };
    if (payload.lat === null || payload.lat === undefined) delete payload.lat;
    if (payload.lng === null || payload.lng === undefined) delete payload.lng;
    let booking;
    try { booking = await createBookingFor(claim.customerId, payload); }
    catch (e) {
      await rpc('api_release_booking_request', { p_id: id }).catch(() => { });     // the request goes back to waiting, so it can be retried or declined
      throw e;
    }
    let request = { ...claim.request, status: 'approved', bookingId: booking.id };
    try { request = await rpc('api_finish_booking_request', { p_id: id, p_booking: booking.id }); }
    catch (e) { log.error('booking was created but the request could not be linked:', id, e.message); }
    res.json({ request, booking });
  }));
  app.post('/api/provider/booking-requests/:id/decline', auth(), writeLimiter, ah(async (req, res) => {
    const reason = typeof bodyOf(req).reason === 'string' ? bodyOf(req).reason.trim().slice(0, 200) : '';
    if (reason) await moderate(req, reason, 'chat');                               // the reason is read by the customer
    res.json(await rpc('api_decline_booking_request', { p_user: req.user.id, p_id: uuidParam(req.params.id), p_reason: reason || null }));
  }));

  app.get('/api/bookings', auth(), ah(async (req, res) => res.json({ items: await rpc('api_list_bookings', { p_user: req.user.id }) })));
  app.get('/api/bookings/:id', auth(), ah(async (req, res) => res.json(await rpc('api_get_booking', { p_user: req.user.id, p_id: uuidParam(req.params.id) }))));

  const after = (id, out) => { bus.emit(`track:${id}`); return out; };

  /** Reject abusive text BEFORE it is stored. kind = 'chat' | 'review' | 'reply' (selects the wording). */
  async function moderateFor(userId, text, kind, extra = {}) {
    if (typeof text !== 'string' || !text.trim()) return;
    const r = await moderator.check(text, { userId, kind, ...extra });
    if (!r.ok) {
      log.info(`moderation blocked ${kind} from ${userId} (${r.by})`);
      throw new ApiError(422, 'content_blocked', MODERATION_MESSAGES[kind]);
    }
  }
  const moderate = (req, text, kind, extra) => moderateFor(req.user.id, text, kind, extra);
  app.post('/api/bookings/:id/finish', auth(), writeLimiter, ah(async (req, res) => {
    const id = uuidParam(req.params.id);
    res.json(after(id, await rpc('api_finish_booking', { p_user: req.user.id, p_id: id })));
  }));
  app.post('/api/bookings/:id/cancel', auth(), writeLimiter, ah(async (req, res) => {
    const id = uuidParam(req.params.id);
    await rpc('api_cancel_booking', { p_user: req.user.id, p_id: id });
    res.json(after(id, await rpc('api_get_booking', { p_user: req.user.id, p_id: id })));
  }));

  app.post('/api/bookings/:id/rating', auth(), writeLimiter, ah(async (req, res) => {
    const stars = Number(bodyOf(req).stars);
    if (!Number.isInteger(stars)) throw new ApiError(422, 'invalid', 'Choose a rating from 1 to 5.');
    res.status(201).json(await rpc('api_rate_booking', { p_user: req.user.id, p_id: uuidParam(req.params.id), p_stars: stars }));
  }));

  app.post('/api/bookings/:id/review', auth(), writeLimiter, ah(async (req, res) => {
    const b = bodyOf(req);
    await moderate(req, b.text, 'review');
    res.status(201).json(await rpc('api_review_booking', {
      p_user: req.user.id, p_booking: uuidParam(req.params.id), p_service: null,
      p_text: typeof b.text === 'string' ? b.text : '', p_images: ownedPublicUrls(b.images, req.user.id)
    }));
  }));

  // Rating and review in ONE call, from the prompt on the service page. The text is checked before anything is saved,
  // and the database does both steps in one transaction, so a blocked review can never leave a lone rating behind.
  app.post('/api/bookings/:id/rate-and-review', auth(), writeLimiter, ah(async (req, res) => {
    const b = bodyOf(req);
    const stars = Number(b.stars);
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new ApiError(422, 'invalid', 'Choose a rating from 1 to 5.');
    await moderate(req, b.text, 'review', { stars });
    res.status(201).json(await rpc('api_rate_and_review', {
      p_user: req.user.id, p_booking: uuidParam(req.params.id), p_stars: stars,
      p_text: typeof b.text === 'string' ? b.text : '', p_images: ownedPublicUrls(b.images, req.user.id)
    }));
  }));

  // Only the author can change or remove a review; the database checks that again.
  app.patch('/api/reviews/:id', auth(), writeLimiter, ah(async (req, res) => {
    const b = bodyOf(req);
    await moderate(req, b.text, 'review');
    const stars = b.stars === undefined || b.stars === null ? null : Number(b.stars);
    if (stars !== null && (!Number.isInteger(stars) || stars < 1 || stars > 5)) throw new ApiError(422, 'invalid', 'Choose a rating from 1 to 5.');
    res.json(await rpc('api_edit_review', {
      p_user: req.user.id, p_review: idParam(req.params.id), p_text: typeof b.text === 'string' ? b.text : '',
      p_images: b.images === undefined ? null : ownedPublicUrls(b.images, req.user.id), p_stars: stars
    }));
  }));
  app.delete('/api/reviews/:id', auth(), writeLimiter, ah(async (req, res) => {
    res.json(await rpc('api_delete_review', { p_user: req.user.id, p_review: idParam(req.params.id) }));
  }));

  // Same thing from the service page: attaches to the user's latest rated job of that service
  app.post('/api/services/:id/reviews', auth(), writeLimiter, ah(async (req, res) => {
    const b = bodyOf(req);
    await moderate(req, b.text, 'review');
    res.status(201).json(await rpc('api_review_booking', {
      p_user: req.user.id, p_booking: null, p_service: idParam(req.params.id),
      p_text: typeof b.text === 'string' ? b.text : '', p_images: ownedPublicUrls(b.images, req.user.id)
    }));
  }));

  /** Evidence paths must come from this user's own /uploads/evidence call. */
  function ownedEvidence(raw, userId) {
    const evidence = toStringList(raw);
    for (const p of evidence) {
      if (!p.startsWith(`reports/${userId}/`) || p.includes('..') || /[\s"'<>]/.test(p)) {
        throw new ApiError(422, 'invalid', 'One of the evidence images was not uploaded through SkillLink.');
      }
    }
    return evidence;
  }

  app.post('/api/bookings/:id/report', auth(), writeLimiter, ah(async (req, res) => {
    const b = bodyOf(req);
    const evidence = ownedEvidence(b.evidence, req.user.id);
    res.status(201).json(await rpc('api_report_booking', {
      p_user: req.user.id, p_id: uuidParam(req.params.id),
      p_reason: typeof b.reason === 'string' ? b.reason : '', p_details: typeof b.details === 'string' ? b.details : '', p_evidence: evidence
    }));
  }));

  // Anyone signed in (except the review's author) can flag an abusive review. An admin decides what happens to it.
  app.post('/api/reviews/:id/report', auth(), writeLimiter, ah(async (req, res) => {
    const b = bodyOf(req);
    res.status(201).json(await rpc('api_report_review', {
      p_user: req.user.id, p_review: idParam(req.params.id),
      p_reason: typeof b.reason === 'string' ? b.reason : '', p_details: typeof b.details === 'string' ? b.details : ''
    }));
  }));

  // A provider reports a client for inappropriate behavior on one of the provider's bookings. Evidence is optional.
  app.post('/api/provider/bookings/:id/report-client', auth(), writeLimiter, ah(async (req, res) => {
    const b = bodyOf(req);
    const evidence = ownedEvidence(b.evidence, req.user.id);
    res.status(201).json(await rpc('api_report_client', {
      p_user: req.user.id, p_booking: uuidParam(req.params.id),
      p_reason: typeof b.reason === 'string' ? b.reason : '', p_details: typeof b.details === 'string' ? b.details : '',
      p_evidence: evidence
    }));
  }));

  /* ------------------------------------------------------------- live tracking */

  /** The booking's venue and the provider's home area, found once and remembered for a minute. The venue is the pin saved with
   *  the booking, or else the typed address looked up on the map; the provider's area is only a rough 1 km spot. Both are
   *  fallbacks, so the map always has something to show before anyone starts sharing a live position. */
  const trackBasics = new Map();
  function trackBasicsFor(userId, id) {
    const hit = trackBasics.get(id);
    if (hit && Date.now() - hit.at < 60000) return hit.p;
    const p = (async () => {
      let b;
      try { b = await rpc('api_get_booking', { p_user: userId, p_id: id }); } catch { return {}; }
      if (!b) return {};
      const round = pt => ({ lat: roundArea(pt.lat), lng: roundArea(pt.lng) });
      const venue = findCoords(b.destination) || (typeof b.location === 'string' ? await geocodeText(b.location) : null);
      const home = b.providerId ? await providerPoint(b.providerId, null) : null;
      return {
        destination: venue ? { lat: venue.lat, lng: venue.lng } : null,
        providerBase: home ? { ...round(home), approx: !home.exact } : null
      };
    })();
    if (trackBasics.size > 500) trackBasics.clear();
    trackBasics.set(id, { p, at: Date.now() });
    return p;
  }

  /** api_track plus who is asking (role) and the customer's shared position. If the migration has not been run, plain api_track.
   *  The venue and the provider's home area are added when the database has no venue pin. */
  async function trackSnapshot(userId, id) {
    const [t, x, basics] = await Promise.all([
      rpc('api_track', { p_user: userId, p_booking: id }),
      rpc('api_track_extra', { p_user: userId, p_booking: id }).catch(e => { if (e.status === 404) throw e; return null; }),
      Promise.race([trackBasicsFor(userId, id), sleep(3500).then(() => ({}))]).catch(() => ({}))
    ]);
    const out = x ? { ...t, role: x.role, customer: x.customer || null, customerName: x.customerName } : { ...t };
    if (!out.destination && basics.destination) out.destination = basics.destination;
    if (basics.providerBase) out.providerBase = basics.providerBase;
    return out;
  }

  /** The customer's phone posts its position while the job is ongoing (only if they chose to share it). */
  app.post('/api/bookings/:id/location', auth(), trackLimiter, ah(async (req, res) => {
    const b = bodyOf(req);
    const lat = Number(b.lat), lng = Number(b.lng);
    const accuracy = b.accuracy === undefined || b.accuracy === null ? null : Number(b.accuracy);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) throw new ApiError(422, 'invalid', 'Location is not valid.');
    const id = uuidParam(req.params.id);
    await rpc('api_post_customer_location', { p_user: req.user.id, p_booking: id, p_lat: lat, p_lng: lng, p_accuracy: Number.isFinite(accuracy) ? Math.max(0, Math.min(accuracy, 100000)) : null });
    bus.emit(`track:${id}`);
    res.json({ ok: true });
  }));
  app.delete('/api/bookings/:id/location', auth(), trackLimiter, ah(async (req, res) => {
    const id = uuidParam(req.params.id);
    await rpc('api_stop_customer_location', { p_user: req.user.id, p_booking: id });
    bus.emit(`track:${id}`);
    res.json({ ok: true });
  }));

  /** The customer corrects the meeting place (usually a misspelled address that had no pin, so the map had no destination).
   *  The pin they confirmed is saved; without one the corrected text is looked up. The provider is notified by the database
   *  function, and everyone watching the live map gets the new venue straight away. */
  app.patch('/api/bookings/:id/destination', auth(), writeLimiter, ah(async (req, res) => {
    const id = uuidParam(req.params.id), b = bodyOf(req);
    const location = typeof b.location === 'string' ? b.location.trim().replace(/\s+/g, ' ') : '';
    if (location.length < 3 || location.length > 200) throw new ApiError(422, 'invalid', 'Enter the meeting place (3 to 200 characters).');
    let pin = pinFrom(b);
    if (!pin) {
      const found = await Promise.race([geocodeText(location), sleep(8000).then(() => null)]).catch(() => null);
      if (found && validPoint(found)) pin = { lat: found.lat, lng: found.lng };
    }
    const out = await rpc('api_set_booking_destination', { p_user: req.user.id, p_booking: id, p_location: location, p_lat: pin ? pin.lat : null, p_lng: pin ? pin.lng : null });
    trackBasics.delete(id);
    bus.emit(`track:${id}`);
    res.json(out);
  }));

  app.get('/api/bookings/:id/track', auth(), trackLimiter, ah(async (req, res) => {
    res.json(await trackSnapshot(req.user.id, uuidParam(req.params.id)));
  }));

  // EventSource cannot send an Authorization header. Putting the access token in the URL would leak it
  // into server logs, proxies and browser history, so the browser first trades its token for a
  // 30-second, single-use ticket that is only valid for this one booking.
  const tickets = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, v] of tickets) if (v.exp < now) tickets.delete(k); }, 30000).unref();
  app.post('/api/bookings/:id/track/ticket', auth(), trackLimiter, ah(async (req, res) => {
    const id = uuidParam(req.params.id);
    await rpc('api_track', { p_user: req.user.id, p_booking: id });          // proves the caller is part of this booking
    if (tickets.size > 5000) tickets.clear();
    const ticket = crypto.randomBytes(24).toString('base64url');
    tickets.set(ticket, { userId: req.user.id, bookingId: id, exp: Date.now() + 30000 });
    res.json({ ticket });
  }));
  const ticketAuth = ah(async (req, res, next) => {
    const t = qstr(req.query.ticket) || '';
    const rec = t ? tickets.get(t) : null;
    if (t) tickets.delete(t);                                                  // single use
    if (!rec || rec.exp < Date.now() || rec.bookingId !== String(req.params.id).toLowerCase()) throw new ApiError(401, 'unauthorized', 'Please log in to continue.');
    req.user = { id: rec.userId };
    next();
  });

  const streams = new Map();   // user id -> open stream count
  app.get('/api/bookings/:id/track/stream', ticketAuth, trackLimiter, ah(async (req, res) => {
    const id = uuidParam(req.params.id);
    const userId = req.user.id;
    const snap = await trackSnapshot(userId, id);   // also proves the user is part of this booking
    if ((streams.get(userId) || 0) >= 5) throw new ApiError(429, 'too_many_streams', 'Too many open tracking views.');
    streams.set(userId, (streams.get(userId) || 0) + 1);

    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive', 'X-Accel-Buffering': 'no'
    });
    res.flushHeaders();
    res.write('retry: 4000\n\n');

    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    const fingerprint = t => JSON.stringify({ ...t, ageSeconds: 0, customer: t.customer ? { ...t.customer, ageSeconds: 0 } : null });
    let last = fingerprint(snap), busy = false, closed = false;
    send('track', snap);

    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(poll); clearInterval(beat);
      bus.off(`track:${id}`, refresh);
      streams.set(userId, Math.max(0, (streams.get(userId) || 1) - 1));
    };
    async function refresh() {
      if (busy || closed) return;
      busy = true;
      try {
        const t = await trackSnapshot(userId, id);
        const fp = fingerprint(t);
        if (fp !== last) { last = fp; send('track', t); }
        if (t.status !== 'Ongoing') { send('end', { status: t.status }); cleanup(); res.end(); }
      } catch (e) {
        if (e.status === 404) { cleanup(); res.end(); }
      } finally { busy = false; }
    }
    const poll = setInterval(refresh, 5000);          // also covers writes from other server instances
    const beat = setInterval(() => { if (!closed) res.write(': ping\n\n'); }, 25000);
    bus.on(`track:${id}`, refresh);
    req.on('close', cleanup);
    if (snap.status !== 'Ongoing') { send('end', { status: snap.status }); cleanup(); res.end(); }
  }));

  /* ------------------------------------------------------------ notifications */

  app.get('/api/notifications', auth(), ah(async (req, res) => res.json(await rpc('api_notifications', { p_user: req.user.id }))));
  app.post('/api/notifications/read-all', auth(), ah(async (req, res) => res.json(await rpc('api_notifications_read_all', { p_user: req.user.id }))));
  app.patch('/api/notifications/:id', auth(), ah(async (req, res) => {
    const unread = bodyOf(req).unread;
    if (typeof unread !== 'boolean') throw new ApiError(422, 'invalid', '"unread" must be true or false.');
    res.json(await rpc('api_notification_update', { p_user: req.user.id, p_id: idParam(req.params.id), p_unread: unread }));
  }));
  app.delete('/api/notifications/:id', auth(), ah(async (req, res) => {
    res.json(await rpc('api_notification_delete', { p_user: req.user.id, p_id: idParam(req.params.id) }));
  }));

  /* ---------------------------------------------------------------- chat */

  app.get('/api/chats', auth(), ah(async (req, res) => res.json({ items: await rpc('api_chat_list', { p_user: req.user.id }) })));
  app.get('/api/chats/:userId/messages', auth(), ah(async (req, res) => {
    const afterId = qstr(req.query.after);
    res.json(await rpc('api_chat_messages', {
      p_user: req.user.id, p_other: uuidParam(req.params.userId), p_after: afterId && /^\d{1,15}$/.test(afterId) ? Number(afterId) : 0
    }));
  }));
  app.post('/api/chats/:userId/messages', auth(), chatLimiter, ah(async (req, res) => {
    const text = typeof bodyOf(req).text === 'string' ? bodyOf(req).text : '';
    const images = ownedPublicUrls(bodyOf(req).images, req.user.id, 'chat');
    if (!text.trim() && !images.length) throw new ApiError(422, 'invalid', 'Write a message or attach a photo.');
    // The last few lines of the conversation tell the moderator what this message is answering. Best effort: no context is fine.
    let context = [];
    if (text.trim() && moderator.status && moderator.status().ai) {
      try { context = await rpc('api_chat_context', { p_user: req.user.id, p_other: uuidParam(req.params.userId), p_limit: 4 }); }
      catch (e) { log.warn('api_chat_context failed (run migration_schedule_services_tracking.sql):', e.message); }
    }
    await moderate(req, text, 'chat', { context });
    // p_images is only sent when there are photos, so plain text chat keeps working even before the migration is run
    res.status(201).json(await rpc('api_chat_send', {
      p_user: req.user.id, p_other: uuidParam(req.params.userId), p_text: text, ...(images.length ? { p_images: images } : {})
    }));
  }));

  /* -------------------------------------------------------------------- AI */

  /** Database-backed tools handed to the assistant (gemini.js). */
  // Actions that need a button press wait here (10 minutes, single use, only for the user they were made for).
  const pendingActions = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, v] of pendingActions) if (v.exp < now) pendingActions.delete(k); }, 60000).unref();

  function assistantTools(user, ctx = {}) {
    const compact = s => ({ id: s.id, name: s.name, category: s.category, provider: s.provider, price: s.price, unit: s.unit, rating: s.rating, reviews: s.reviews, availability: s.availability });

    async function prepareBooking(a) {
      let svc;
      try { svc = await rpc('api_get_service', { p_id: a.serviceId, p_viewer: user.id }); svc = await withSchedule(svc, svc && svc.providerId); }
      catch (e) { if (e instanceof ApiError && e.status !== 404) throw e; throw new ApiError(404, 'not_found', 'That service is not available.'); }
      if (svc.isOwn) throw new ApiError(422, 'invalid', 'You cannot hire your own service.');
      if (svc.status !== 'active') throw new ApiError(404, 'not_found', 'That service is not available.');

      const now = localNow(cfg.timeZone);
      const notes = [];
      let date = a.date, time = a.time;
      const assumedDay = a.assumedDay !== undefined ? a.assumedDay : !date;
      const assumedTime = a.assumedTime !== undefined ? a.assumedTime : !time;
      if (!date) date = shiftDate(now.date, 1);
      if (!time) time = '09:00';
      if (date < now.date || (date === now.date && time <= now.time)) { date = shiftDate(date < now.date ? now.date : date, 1); }

      const outside = !isOpenDay(svc.schedule || svc.availability, date);       // the provider decides; a closed day is only a heads-up

      const wantsOnline = ONLINE_METHODS.includes(a.paymentMethod);
      const method = wantsOnline || !a.paymentMethod ? 'cash' : a.paymentMethod;
      const qty = svc.unit === 'per job' ? 1 : Math.max(1, Math.min(30, Math.trunc(a.quantity) || 1));
      const subtotal = Number(svc.price) * qty;
      const fee = Math.round(subtotal * state.platformFee);
      const label = whenLabel(date, time);

      if (assumedDay) notes.push('You did not give a day, so I used tomorrow.');
      if (assumedTime) notes.push('You did not give a time, so I used 9:00 AM.');
      if (wantsOnline) notes.push('Online payment is completed at checkout, where you enter your payment details, so I used cash here.');
      else if (!a.paymentMethod) notes.push('You did not choose a payment method, so I used cash.');
      if (outside) notes.push(`${svc.provider} is not usually available then (schedule: ${svc.availability}), so they will decide whether to accept it.`);

      const summary = `${svc.name} by ${svc.provider} is rated ${Number(svc.rating).toFixed(1)}. Here is the request I would send. Nothing is booked or charged until the provider accepts. ${notes.join(' ')}`.trim();
      return {
        result: {
          service: { id: svc.id, name: svc.name, provider: svc.provider, price: svc.price, unit: svc.unit, availability: svc.availability },
          date, time, whenLabel: label, quantity: qty, paymentMethod: method, subtotal, fee, total: subtotal + fee, notes, summary
        },
        steps: [`Matched ${svc.name} by ${svc.provider}`, `Checked availability (${svc.availability})`, 'Prepared a request for your review'],
        card: { type: 'book', serviceId: svc.id, qty, method, state: 'proposed', date, time, whenLabel: label }
      };
    }

    /* ---- actions: what the assistant can DO for the customer ---- */

    // run    = happens at once (small, easy to undo)
    // ask    = happens at once only if the customer turned on "Act without asking", otherwise they press Confirm
    // always = the customer presses Confirm every time (money released, cancelling, public text, edits, deletes)
    // anything not listed is read-only
    const RUN = 'run', ASK = 'ask', ALWAYS = 'always';
    const POLICY = {
      add_to_cart: RUN, remove_from_cart: RUN, mark_notifications_read: RUN,
      book_service: ASK, message_provider: ASK, create_service_request: ASK, rate_booking: ASK, create_service: ASK,
      cancel_booking: ALWAYS, finish_booking: ALWAYS, write_review: ALWAYS, update_profile: ALWAYS,
      update_service: ALWAYS, delete_service: ALWAYS, reply_to_review: ALWAYS
    };
    const TITLES = {
      book_service: 'Send a request for this service', cancel_booking: 'Cancel this booking', finish_booking: 'Finish this job and release payment',
      rate_booking: 'Rate this provider', write_review: 'Post this review', message_provider: 'Send this message',
      create_service_request: 'Request this service', update_profile: 'Update your profile', create_service: 'List this service',
      update_service: 'Change this service', delete_service: 'Delete this service', reply_to_review: 'Post this reply'
    };
    const MAX_WRITES_PER_MESSAGE = 3;
    const writes = { n: 0 };

    const num = v => { const n = Number(v); return Number.isFinite(n) ? n : undefined; };
    const str = (v, n = 600) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
    const ok = (summary, more = {}) => ({ result: { summary, ...(more.result || {}) }, steps: more.steps || [], ...(more.refresh ? { refresh: more.refresh } : {}), ...(more.card ? { card: more.card } : {}) });
    const bookArgs = a => ({
      serviceId: idParam(a.service_id),
      date: /^\d{4}-\d{2}-\d{2}$/.test(a.date || '') ? a.date : undefined,
      time: /^\d{2}:\d{2}$/.test(a.time || '') ? a.time : undefined,
      paymentMethod: gemini.PAY_METHODS.includes(a.payment_method) ? a.payment_method : undefined,
      quantity: num(a.quantity)
    });
    const serviceData = a => {
      const d = {};
      for (const k of ['name', 'category', 'unit', 'description']) if (a[k] !== undefined) d[k] = a[k];
      if (a.price !== undefined) d.price = a.price;
      if (a.skills !== undefined) d.skills = toStringList(a.skills);
      return d;
    };
    const bookingBrief = b => ({ id: b.id, ref: b.ref, status: b.status, service: b.service, provider: b.provider, providerId: b.providerId, when: b.when, total: b.payment ? Number(b.payment.total) : undefined, rated: b.rated, reviewed: b.reviewed });

    /** What the confirm card shows. Also validates ids early so a bad request fails before the customer sees a button. */
    async function preview(name, a) {
      const rows = [];
      const add = (l, v) => { if (v !== undefined && v !== null && String(v).trim() !== '') rows.push([l, String(v)]); };
      const title = TITLES[name];
      if (['cancel_booking', 'finish_booking', 'rate_booking', 'write_review'].includes(name)) {
        const b = await rpc('api_get_booking', { p_user: user.id, p_id: uuidParam(a.booking_id) });
        add('Booking', `${b.service} (${b.ref})`); add('Provider', b.provider);
        if (name === 'cancel_booking') add('Effect', 'The booking is cancelled. Any money held for it is returned to you.');
        if (name === 'finish_booking') add('Effect', 'The job is marked complete and held money is released to the provider.');
        if (name === 'rate_booking') add('Rating', `${a.stars} of 5`);
        if (name === 'write_review') add('Review', str(a.text, 300));
      } else if (name === 'book_service') {
        const p = (await prepareBooking(bookArgs(a))).result;
        add('Service', p.service.name); add('Provider', p.service.provider); add('When', p.whenLabel);
        add('Pay with', p.paymentMethod); add('Estimated total', peso(p.total));
      } else if (name === 'message_provider') {
        const pr = await rpc('api_get_provider', { p_id: uuidParam(a.provider_id), p_viewer: user.id });
        add('To', pr.name); add('Message', str(a.text, 300));
      } else if (name === 'create_service_request') {
        add('Service', a.name); add('Category', a.category); if (a.budget !== undefined) add('Budget', peso(a.budget)); add('Where', a.location); add('Details', str(a.description, 200));
      } else if (name === 'update_profile') {
        for (const k of ['name', 'age', 'contact', 'location', 'bio']) add(k[0].toUpperCase() + k.slice(1), a[k]);
      } else if (name === 'create_service' || name === 'update_service') {
        add('Service', a.name); add('Category', a.category); if (a.price !== undefined) add('Price', `${peso(a.price)} ${a.unit || ''}`.trim()); add('Details', str(a.description, 200));
      } else if (name === 'delete_service') {
        const sv = await rpc('api_get_service', { p_id: idParam(a.service_id), p_viewer: user.id });
        add('Service', sv.name); add('Effect', 'The service is removed from your listings.');
      } else if (name === 'reply_to_review') {
        add('Reply', str(a.text, 300));
      }
      return { title, rows };
    }

    const exec = {
      async find_nearby_services(a) {
        let origin = null, label = 'your location';
        if (a.place) {
          origin = await geocodeText(a.place); label = a.place;
          if (!origin) throw new ApiError(422, 'not_found', `I could not find "${a.place}" on the map.`);
        } else if (validPoint(ctx.location)) origin = ctx.location;
        if (!origin) throw new ApiError(422, 'no_location', 'I do not know where you are yet. Tap the location button beside the search bar, or name a city or address.');
        const radiusKm = Math.min(100, Math.max(1, num(a.radius_km) || 10));
        const out = await nearby({
          origin, radiusKm, q: str(a.query, 80) || undefined, category: gemini.CATEGORIES.includes(a.category) ? a.category : undefined,
          maxPrice: num(a.max_price), sort: ['distance', 'rating', 'price_asc'].includes(a.sort) ? a.sort : 'distance'
        });
        const pick = i => ({ id: i.id, name: i.name, provider: i.provider, providerId: i.providerId, category: i.category, price: i.price, unit: i.unit, rating: i.rating, distanceKm: i.distanceKm, approx: i.approx, availability: i.availability });
        const main = (out.wantsMatch ? out.matches : out.available).slice(0, 5);
        const others = out.wantsMatch ? out.available.slice(0, 3) : [];
        const total = out.matches.length + out.available.length;
        const summary = main.length ? `${main.length} found within ${radiusKm} km of ${label}. The closest is ${main[0].name} by ${main[0].provider}, ${main[0].distanceKm} km away.`
          : out.nearestOutside ? `Nothing matches within ${radiusKm} km. The closest match is ${out.nearestOutside.name} by ${out.nearestOutside.provider}, ${out.nearestOutside.distanceKm} km away.`
            : `Nothing found within ${radiusKm} km of ${label}.`;
        return {
          result: { summary, radiusKm, ...(out.wantsMatch ? { matches: main.map(pick) } : {}), nearby: (out.wantsMatch ? others : main).map(pick), withoutKnownLocation: out.unlocated, nearestOutside: out.nearestOutside, distancesAreApproximate: main.some(i => i.approx) },
          steps: [`Searched within ${radiusKm} km of ${label}`, `Found ${total} service${total === 1 ? '' : 's'} in range`],
          ...(main.length ? { card: { type: 'nearby', label, items: main.map(pick) } } : {})
        };
      },

      async book_service(a) {
        const p = (await prepareBooking(bookArgs(a))).result;
        const me = await rpc('api_me', { p_user: user.id });
        const location = str(a.location, 200) || (me && me.profile && me.profile.location) || '';
        if (!location.trim()) throw new ApiError(422, 'invalid', 'I need the address for the job. Ask the customer where it should take place.');
        const pin = !str(a.location, 200) ? await ownPin(user.id) : null;      // the saved pin belongs to the profile address only
        await createRequestFor(user.id, { serviceId: p.service.id, location, date: p.date, time: p.time, qty: p.quantity, method: p.paymentMethod, ...(pin || {}) });
        return ok(`Sent a request for ${p.service.name} to ${p.service.provider} for ${p.whenLabel}. They will accept or decline it and you will see the answer in your notifications. Nothing is booked or charged until they accept. ${p.notes.join(' ')}`.trim(),
          { steps: [`Sent a request for ${p.service.name}`], refresh: ['requests', 'notifications'] });
      },

      async list_my_bookings(a) {
        let list = await rpc('api_list_bookings', { p_user: user.id });
        const want = str(a.status, 20).toLowerCase();
        if (want) list = list.filter(b => String(b.status).toLowerCase() === want);
        const items = list.slice(0, 10).map(bookingBrief);
        return ok(items.length ? `You have ${list.length} booking${list.length === 1 ? '' : 's'}.` : 'No bookings found.', { result: { items }, steps: ['Read your bookings'] });
      },

      async cancel_booking(a) {
        const id = uuidParam(a.booking_id);
        await rpc('api_cancel_booking', { p_user: user.id, p_id: id }); after(id);
        return ok('The booking was cancelled.', { steps: ['Cancelled the booking'], refresh: ['bookings', 'notifications'] });
      },
      async finish_booking(a) {
        const id = uuidParam(a.booking_id);
        after(id, await rpc('api_finish_booking', { p_user: user.id, p_id: id }));
        return ok('The job is marked finished.', { steps: ['Finished the job'], refresh: ['bookings', 'notifications'] });
      },
      async rate_booking(a) {
        const stars = Math.trunc(Number(a.stars));
        if (!(stars >= 1 && stars <= 5)) throw new ApiError(422, 'invalid', 'Choose a rating from 1 to 5.');
        await rpc('api_rate_booking', { p_user: user.id, p_id: uuidParam(a.booking_id), p_stars: stars });
        return ok(`Rated ${stars} of 5.`, { steps: ['Saved the rating'], refresh: ['bookings'] });
      },
      async write_review(a) {
        await moderateFor(user.id, a.text, 'review');
        await rpc('api_review_booking', { p_user: user.id, p_booking: uuidParam(a.booking_id), p_service: null, p_text: str(a.text), p_images: [] });
        return ok('Your review was posted.', { steps: ['Posted the review'], refresh: ['bookings'] });
      },
      async message_provider(a) {
        await moderateFor(user.id, a.text, 'chat');
        await rpc('api_chat_send', { p_user: user.id, p_other: uuidParam(a.provider_id), p_text: str(a.text) });
        return ok('Message sent.', { steps: ['Sent the message'], refresh: ['chats'] });
      },

      async add_to_cart(a) {
        await rpc('api_cart_add', { p_user: user.id, p_service: idParam(a.service_id) });
        return ok('Added to your cart.', { steps: ['Added to cart'], refresh: ['cart'] });
      },
      async remove_from_cart(a) {
        await rpc('api_cart_remove', { p_user: user.id, p_service: idParam(a.service_id) });
        return ok('Removed from your cart.', { steps: ['Removed from cart'], refresh: ['cart'] });
      },
      async view_cart() {
        const c = await rpc('api_cart_list', { p_user: user.id });
        const items = ((c && c.items) || []).map(i => ({ id: i.id, name: i.name, provider: i.provider, price: i.price, unit: i.unit }));
        return ok(items.length ? `${items.length} item${items.length === 1 ? '' : 's'} in your cart.` : 'Your cart is empty.', { result: { items }, steps: ['Read your cart'] });
      },

      async create_service_request(a) {
        const category = gemini.CATEGORIES.includes(a.category) ? a.category : '';
        await rpc('api_create_request', { p_user: user.id, p_data: { name: str(a.name, 80), category, budget: num(a.budget), location: str(a.location, 120), description: str(a.description, 400) } });
        return ok('Your request was sent. You will be notified when a provider offers it.', { steps: ['Sent the service request'], refresh: ['notifications'] });
      },
      async get_notifications() {
        const out = await rpc('api_notifications', { p_user: user.id });
        return ok('Here are your latest notifications.', { result: { notifications: limitArrays(out, 8) }, steps: ['Read your notifications'] });
      },
      async mark_notifications_read() {
        await rpc('api_notifications_read_all', { p_user: user.id });
        return ok('All notifications are marked as read.', { steps: ['Marked notifications as read'], refresh: ['notifications'] });
      },
      async update_profile(a) {
        const patch = {};
        for (const k of ['name', 'age', 'contact', 'location', 'bio']) if (a[k] !== undefined) patch[k] = a[k];
        if (!Object.keys(patch).length) throw new ApiError(422, 'invalid', 'Nothing to change.');
        await rpc('api_update_profile', { p_user: user.id, p_patch: patch });
        return ok('Your profile was updated.', { steps: ['Updated your profile'], refresh: ['profile'] });
      },

      async get_provider_dashboard() {
        return ok('Here is your provider dashboard.', { result: { dashboard: limitArrays(await rpc('api_provider_dashboard', { p_user: user.id }), 6) }, steps: ['Read your provider dashboard'] });
      },
      async list_provider_bookings() {
        const list = await rpc('api_provider_bookings', { p_user: user.id });
        return ok(`${list.length} job${list.length === 1 ? '' : 's'}.`, { result: { items: list.slice(0, 10).map(bookingBrief) }, steps: ['Read your jobs'] });
      },
      async create_service(a) {
        await rpc('api_provider_save_service', { p_user: user.id, p_id: null, p_data: { skills: [], ...serviceData(a) } });
        return ok(`${a.name} is now listed.`, { steps: ['Listed the service'], refresh: ['dashboard', 'catalog'] });
      },
      async update_service(a) {
        const id = idParam(a.service_id);
        const cur = await rpc('api_get_service', { p_id: id, p_viewer: user.id });
        if (!cur.isOwn) throw new ApiError(403, 'forbidden', 'That is not your service.');
        const data = { name: cur.name, category: cur.category, price: cur.price, unit: cur.unit, description: cur.description, skills: cur.skills || [], ...serviceData(a) };
        await rpc('api_provider_save_service', { p_user: user.id, p_id: id, p_data: data });
        return ok(`${data.name} was updated.`, { steps: ['Updated the service'], refresh: ['dashboard', 'catalog'] });
      },
      async delete_service(a) {
        await rpc('api_provider_delete_service', { p_user: user.id, p_id: idParam(a.service_id) });
        return ok('The service was deleted.', { steps: ['Deleted the service'], refresh: ['dashboard', 'catalog'] });
      },
      async reply_to_review(a) {
        await moderateFor(user.id, a.text, 'reply');
        await rpc('api_provider_reply', { p_user: user.id, p_review: idParam(a.review_id), p_text: str(a.text) });
        return ok('Your reply was posted.', { steps: ['Posted the reply'] });
      }
    };

    /** Runs an action now, or parks it until the customer presses Confirm. */
    async function runAction(name, a) {
      if (!exec[name]) throw new ApiError(400, 'invalid', 'Unknown action.');
      const policy = POLICY[name];
      if (policy === ALWAYS || (policy === ASK && !ctx.autoApprove)) {
        let mine = 0; for (const v of pendingActions.values()) if (v.userId === user.id) mine++;
        if (mine >= 5) throw new ApiError(429, 'rate_limited', 'There are already several actions waiting for your confirmation. Confirm or cancel them first.');
        const pv = await preview(name, a);
        const actionId = randomUUID();
        pendingActions.set(actionId, { userId: user.id, name, args: a, exp: Date.now() + 10 * 60000 });
        return {
          result: { status: 'needs_confirmation', summary: `Waiting for the customer to confirm: ${pv.title}. Nothing has changed yet.` },
          steps: [`Prepared: ${pv.title}`],
          card: { type: 'confirm', actionId, title: pv.title, rows: pv.rows, state: 'proposed' }
        };
      }
      if (policy && ++writes.n > MAX_WRITES_PER_MESSAGE) throw new ApiError(429, 'rate_limited', 'That is the most changes I make in one message. Ask again for the rest.');
      return exec[name](a);
    }

    async function confirm(actionId) {
      const p = pendingActions.get(actionId);
      if (!p || p.userId !== user.id || p.exp < Date.now()) throw new ApiError(404, 'not_found', 'That action expired. Ask me again.');
      pendingActions.delete(actionId);
      return exec[p.name](p.args);
    }

    const actionTools = { action: runAction, confirm };

    return {
      ...actionTools,
      async searchServices({ query, category, maxPrice, sort }) {
        const filters = { limit: 5, sort: sort || 'rating' };
        if (query) filters.q = query;
        if (category) filters.category = category;
        if (Number.isFinite(maxPrice)) filters.maxPrice = maxPrice;
        const out = await rpc('api_list_services', { p_filters: filters });
        const steps = [`Found ${out.total} matching service${out.total === 1 ? '' : 's'}`];
        if (Number.isFinite(maxPrice)) steps.push(`Filtered to ${peso(maxPrice)} or less`);
        return { result: { total: out.total, items: out.items.map(compact) }, steps, resultIds: out.items.map(i => i.id) };
      },

      prepareBooking,

      async providerLocation() {
        const booking = await rpc('api_active_booking', { p_user: user.id });
        if (!booking) return { result: { found: false, summary: 'You have no ongoing booking to track.' }, steps: [] };
        const t = await rpc('api_track', { p_user: user.id, p_booking: booking.id });
        const dist = t.distanceM == null ? null : t.distanceM < 1000 ? `${t.distanceM} m` : `${(t.distanceM / 1000).toFixed(1)} km`;
        const summary = t.step === 2 ? `${booking.provider} has arrived for ${booking.service}.`
          : t.step === 1 ? (dist ? `${booking.provider} is about ${dist} away, roughly ${t.etaMin} min.` : `${booking.provider} is on the way.`)
            : `Your booking for ${booking.service} (${booking.ref}) is confirmed. ${booking.provider} has not left yet.`;
        return {
          result: { found: true, ref: booking.ref, provider: booking.provider, service: booking.service, step: t.step, distance: dist, etaMin: t.etaMin, summary },
          steps: ['Found your active booking', `Read ${booking.provider}'s live location`],
          card: { type: 'track', ref: booking.ref }
        };
      },

      async paymentSummary() {
        const p = await rpc('api_payment_summary', { p_user: user.id });
        if (!p.any) return { result: { summary: 'You have no payments yet.' }, steps: ['Read your payment records'] };
        const parts = [];
        if (Number(p.held)) parts.push(`${peso(p.held)} is held until your jobs are finished`);
        if (Number(p.released)) parts.push(`${peso(p.released)} was released to providers`);
        if (Number(p.dueCash)) parts.push(`${peso(p.dueCash)} is cash still due`);
        if (Number(p.refunded)) parts.push(`${peso(p.refunded)} was refunded or is being refunded`);
        if (Number(p.paidCash)) parts.push(`${peso(p.paidCash)} was paid in cash`);
        return { result: { ...p, summary: parts.length ? parts.join('; ') + '.' : 'Nothing is pending right now.' }, steps: ['Read your payment records'] };
      }
    };
  }

  app.get('/api/assistant/status', auth(), (req, res) => res.json({ ai: gemini.status() }));

  app.post('/api/assistant/chat', auth(), aiLimiter, ah(async (req, res) => {
    const b = bodyOf(req);
    if (typeof b.message !== 'string' || !b.message.trim()) throw new ApiError(422, 'invalid', 'Write a message.');
    if (b.message.length > 600) throw new ApiError(422, 'invalid', 'Messages can be at most 600 characters.');
    const history = Array.isArray(b.history) ? b.history.filter(h => h && typeof h.text === 'string').slice(-10).map(h => ({ role: h.role === 'user' || h.who === 'me' ? 'user' : 'bot', text: h.text.slice(0, 600) })) : [];
    const loc = b.location && typeof b.location === 'object' ? { lat: Number(b.location.lat), lng: Number(b.location.lng) } : null;
    const context = { location: validPoint(loc) ? { ...loc, exact: true } : null, autoApprove: b.autoApprove === true };
    const reply = await gemini.assistantReply({
      message: b.message, history, tools: assistantTools(req.user, context), timeZone: cfg.timeZone,
      context: { hasLocation: !!context.location, autoApprove: context.autoApprove }
    });
    const { error, ...safe } = reply;   // internal error text stays in the logs
    if (error) log.warn('assistant fell back:', error);
    res.json({ reply: safe });
  }));

  // The "Book" button on a result card: a deterministic proposal, no AI involved.
  app.post('/api/assistant/propose', auth(), writeLimiter, ah(async (req, res) => {
    const b = bodyOf(req);
    const text = typeof b.text === 'string' ? b.text.slice(0, 300) : '';
    const w = gemini.parseWhen(text, new Date(), cfg.timeZone);
    const out = await assistantTools(req.user).prepareBooking({
      serviceId: idParam(b.serviceId),
      date: /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : (text ? w.date : undefined),
      time: /^\d{2}:\d{2}$/.test(b.time || '') ? b.time : (text ? w.time : undefined),
      paymentMethod: gemini.PAY_METHODS.includes(b.method) ? b.method : gemini.parseMethod(text),
      quantity: Number(b.qty) || undefined,
      assumedDay: b.date ? false : text ? w.assumedDay : true,
      assumedTime: b.time ? false : text ? w.assumedTime : true
    });
    res.json({ reply: { who: 'bot', source: 'rules', steps: out.steps, text: out.result.summary, card: out.card } });
  }));

  // The Confirm button on an assistant card. Runs exactly what the assistant prepared, nothing else.
  app.post('/api/assistant/confirm', auth(), writeLimiter, ah(async (req, res) => {
    const id = typeof bodyOf(req).actionId === 'string' ? bodyOf(req).actionId : '';
    const out = await assistantTools(req.user, {}).confirm(id);
    res.json({ reply: { who: 'bot', source: 'action', steps: out.steps || [], text: out.result.summary, ...(out.card ? { card: out.card } : {}), ...(out.refresh ? { refresh: out.refresh } : {}) } });
  }));

  app.post('/api/provider/recommendations', auth(), aiLimiter, ah(async (req, res) => {
    if (!(await rpc('api_is_provider', { p_user: req.user.id }))) throw new ApiError(403, 'forbidden', 'Become a provider first.');
    const skills = toStringList(bodyOf(req).skills);
    if (!skills.length) throw new ApiError(422, 'invalid', 'Enter at least one skill.');
    const market = await rpc('api_market_snapshot', { p_user: req.user.id });
    const out = await gemini.recommendServices({ skills, market });
    if (out.error) log.warn('recommendations fell back:', out.error);
    delete out.error;
    res.json(out);
  }));

  /* ----------------------------------------------------------------- admin */

  app.get('/api/admin/overview', requireAdmin, ah(async (req, res) => {
    const o = (await rpc('api_admin_overview', { p_admin: req.user.id })) || {};
    const list = v => (Array.isArray(v) ? v : []);
    res.json({
      ...o,
      kpis: o.kpis || {},
      thresholds: { lowMax: state.lowMax ?? 2, removeAt: state.removeAt ?? 5, ...(o.thresholds || {}) },
      lowServices: list(o.lowServices), removed: list(o.removed), openReports: list(o.openReports),
      categories: list(o.categories), log: list(o.log)
    });
  }));

  // What customers asked for in the Request a service form (POST /api/service-requests), most requested first, with the totals.
  app.get('/api/admin/demand', requireAdmin, ah(async (req, res) => res.json(await demandAll(500))));

  // Every service ever offered, whatever its status (active, removed by an admin, deleted by the provider).
  app.get('/api/admin/services', requireAdmin, ah(async (req, res) => res.json(await rpc('api_admin_services', { p_admin: req.user.id }))));

  app.get('/api/admin/providers', requireAdmin, ah(async (req, res) => {
    const filters = {};
    for (const k of ['q', 'status', 'sort']) if (qstr(req.query[k])) filters[k] = qstr(req.query[k]).slice(0, 80);
    res.json({ items: await rpc('api_admin_providers', { p_admin: req.user.id, p_filters: filters }) });
  }));

  app.get('/api/admin/providers/:id', requireAdmin, ah(async (req, res) => {
    const d = await rpc('api_admin_provider_detail', { p_admin: req.user.id, p_provider: uuidParam(req.params.id) });
    // evidence is private: hand out 10-minute signed links
    const all = d.reports.flatMap(r => r.evidence);
    const signed = new Map();
    if (all.length) {
      const { data } = await db.storage.from(EVIDENCE_BUCKET).createSignedUrls(all, 600);
      for (const s of data || []) if (s && s.signedUrl) signed.set(s.path, s.signedUrl);
    }
    d.reports = d.reports.map(r => ({ ...r, evidence: r.evidence.map(p => signed.get(p)).filter(Boolean) }));
    res.json(d);
  }));

  app.post('/api/admin/providers/:id/warnings', requireAdmin, ah(async (req, res) => {
    const b = bodyOf(req);
    res.status(201).json(await rpc('api_admin_warn', {
      p_admin: req.user.id, p_provider: uuidParam(req.params.id),
      p_reason: typeof b.reason === 'string' ? b.reason : '', p_message: typeof b.message === 'string' ? b.message : ''
    }));
  }));
  app.post('/api/admin/services/:id/remove', requireAdmin, ah(async (req, res) => res.json(await rpc('api_admin_remove_service', { p_admin: req.user.id, p_service: idParam(req.params.id) }))));
  app.post('/api/admin/services/:id/restore', requireAdmin, ah(async (req, res) => res.json(await rpc('api_admin_restore_service', { p_admin: req.user.id, p_service: idParam(req.params.id) }))));
  app.post('/api/admin/reports/:id/resolve', requireAdmin, ah(async (req, res) => res.json(await rpc('api_admin_resolve_report', { p_admin: req.user.id, p_report: idParam(String(req.params.id).replace(/^R-/i, '')) }))));

  // Reports filed by users: abusive reviews (from anyone) and inappropriate clients (from providers).
  // Client-report evidence is private, so it is handed out as 10-minute signed links.
  app.get('/api/admin/user-reports', requireAdmin, ah(async (req, res) => {
    const d = await rpc('api_admin_user_reports', { p_admin: req.user.id });
    const all = d.clientReports.flatMap(r => r.evidence);
    const signed = new Map();
    if (all.length) {
      const { data } = await db.storage.from(EVIDENCE_BUCKET).createSignedUrls(all, 600);
      for (const x of data || []) if (x && x.signedUrl) signed.set(x.path, x.signedUrl);
    }
    d.clientReports = d.clientReports.map(r => ({ ...r, evidence: r.evidence.map(p => signed.get(p)).filter(Boolean) }));
    res.json(d);
  }));
  app.post('/api/admin/review-reports/:id/resolve', requireAdmin, ah(async (req, res) => {
    const action = bodyOf(req).action;
    res.json(await rpc('api_admin_resolve_review_report', {
      p_admin: req.user.id, p_report: idParam(req.params.id), p_action: action === 'remove' ? 'remove' : 'dismiss'
    }));
  }));
  app.post('/api/admin/client-reports/:id/resolve', requireAdmin, ah(async (req, res) =>
    res.json(await rpc('api_admin_resolve_client_report', { p_admin: req.user.id, p_report: idParam(req.params.id) }))));

  // Where every provider is, for the map on the admin Providers page. The same rough 1 km area the public map uses.
  // Lookups of typed addresses are queued (one per 1.1 s) and remembered, so `pending` providers appear on a later load.
  app.get('/api/admin/provider-locations', requireAdmin, ah(async (req, res) => {
    const list = await rpc('api_admin_providers', { p_admin: req.user.id, p_filters: {} });
    const rows = Array.isArray(list) ? list.filter(p => p && p.id) : [];
    const items = [];
    for (let k = 0; k < rows.length; k += 10) {
      await Promise.all(rows.slice(k, k + 10).map(async p => {
        const pt = await Promise.race([providerPoint(p.id, p), sleep(9000).then(() => undefined)]);
        if (!pt) return;
        items.push({
          id: p.id, name: String(p.name || 'Unnamed'), lat: roundArea(pt.lat), lng: roundArea(pt.lng), place: pt.place || null, approx: !pt.exact,
          services: Number(p.services) || 0, rating: Number(p.reviews) > 0 ? Number(p.rating) || 0 : null, reviews: Number(p.reviews) || 0,
          openReports: Number(p.openReports) || 0, status: p.status && p.status.label ? p.status : { kind: '', label: 'Unknown' }
        });
      }));
    }
    res.json({ items, total: rows.length, pending: rows.length - items.length });
  }));

  /* ---------------------------------------------------------------- feedback
     "How can we improve SkillLink?" Anyone can send it (signed in or not). It lands in the admin dashboard (Feedback section).
     Needs migration_feedback.sql. */
  const FEEDBACK_TOPICS = ['Finding services', 'Hiring and booking', 'Provider tools', 'Chat and messages', 'Maps and live tracking',
    'Payments', 'Look and ease of use', 'Safety and trust', 'Something new', 'Other'];
  const feedbackLimiter = limiter(60 * 60000, 8, { keyGenerator: byUser });

  app.post('/api/feedback', auth({ optional: true }), feedbackLimiter, ah(async (req, res) => {
    const b = bodyOf(req);
    // a hidden field only a bot fills in: pretend it worked and store nothing
    if (typeof b.website === 'string' && b.website.trim()) return res.status(201).json({ ok: true });
    const message = typeof b.message === 'string' ? b.message.trim() : '';
    if (message.length < 10) throw new ApiError(422, 'invalid', 'Tell us a little more: at least 10 characters.');
    if (message.length > 1500) throw new ApiError(422, 'invalid', 'Please keep it under 1,500 characters.');
    const topic = FEEDBACK_TOPICS.includes(b.topic) ? b.topic : 'Other';
    const rating = b.rating === undefined || b.rating === null || b.rating === '' ? null : Number(b.rating);
    if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) throw new ApiError(422, 'invalid', 'Choose a rating from 1 to 5.');
    let email = req.user ? req.user.email || '' : '';
    if (!email && typeof b.email === 'string' && b.email.trim()) {
      email = b.email.trim().slice(0, 120);
      if (!EMAIL_RE.test(email)) throw new ApiError(422, 'invalid', 'That email address does not look right.');
    }
    const page = typeof b.page === 'string' ? b.page.replace(/[^\w ./#-]/g, '').slice(0, 60) : '';
    await rpc('api_submit_feedback', { p_user: req.user ? req.user.id : null, p_data: { topic, rating, message, email, page } });
    res.status(201).json({ ok: true });
  }));

  app.get('/api/admin/feedback', requireAdmin, ah(async (req, res) => {
    const d = (await rpc('api_admin_feedback', { p_admin: req.user.id })) || {};
    res.json({ items: Array.isArray(d.items) ? d.items : [], totals: d.totals || {} });
  }));
  app.post('/api/admin/feedback/:id/status', requireAdmin, ah(async (req, res) => {
    const status = bodyOf(req).status;
    if (!['new', 'reviewed', 'done'].includes(status)) throw new ApiError(422, 'invalid', 'Unknown status.');
    res.json(await rpc('api_admin_feedback_status', { p_admin: req.user.id, p_id: idParam(req.params.id), p_status: status }));
  }));

  /* ------------------------------------------------------- fallthrough + errors */

  app.use('/api', (req, res) => res.status(404).json({ error: { code: 'not_found', message: 'Not found.' } }));

  app.use((err, req, res, next) => {   // eslint-disable-line no-unused-vars
    if (res.headersSent) return res.end();
    if (err instanceof ApiError) return res.status(err.status).json({ error: { code: err.code, message: err.message, ...(err.details !== undefined ? { details: err.details } : {}) } });
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'invalid_json', message: 'The request body is not valid JSON.' } });
    if (err && err.type === 'entity.too.large') return res.status(413).json({ error: { code: 'too_large', message: 'The request is too large.' } });
    log.error(`${req.method} ${req.path}:`, err && err.stack || err);
    res.status(500).json({ error: { code: 'server_error', message: 'Something went wrong on our side. Please try again.' } });
  });

  /* ---------------------------------------------------------------- startup */

  async function ensureBuckets() {
    const wanted = [[PUBLIC_BUCKET, true], [EVIDENCE_BUCKET, false]];
    for (const [id, isPublic] of wanted) {
      try {
        const { data } = await db.storage.getBucket(id);
        if (data) continue;
        const { error } = await db.storage.createBucket(id, { public: isPublic, fileSizeLimit: MAX_IMAGE_BYTES, allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] });
        if (error && !/already exists/i.test(error.message || '')) throw error;
        log.info(`created storage bucket ${id}`);
      } catch (e) {
        log.warn(`could not verify storage bucket ${id}: ${e.message || e}. Uploads will fail until it exists (run supabase_schema.sql).`);
      }
    }
  }

  async function bootstrapAdmin() {
    if (!cfg.adminEmail) { log.warn('ADMIN_EMAIL is not set, so the admin dashboard cannot be opened by anyone. Add ADMIN_EMAIL (and ADMIN_PASSWORD) to .env and restart.'); return; }
    let id = await rpc('api_find_user_id', { p_email: cfg.adminEmail });
    if (!id) {
      if (!cfg.adminPassword) { log.warn(`ADMIN_EMAIL is set but no account exists and ADMIN_PASSWORD is empty. Admin not created.`); return; }
      const { data, error } = await db.auth.admin.createUser({ email: cfg.adminEmail, password: cfg.adminPassword, email_confirm: true });
      if (error) { log.error('could not create the admin account:', error.message); return; }
      id = data.user.id;
      await rpc('api_ensure_profile', { p_user: id, p_email: cfg.adminEmail });
      log.info('admin account created');
    } else if (cfg.adminPassword) {
      // The configured credentials are authoritative for this admin account too.
      // Existing Supabase users otherwise keep their old password indefinitely.
      const { error } = await db.auth.admin.updateUserById(id, { password: cfg.adminPassword });
      if (error) throw new Error(`Could not apply ADMIN_PASSWORD to the configured admin account: ${error.message}`);
    }
    await rpc('api_set_admin', { p_user: id, p_value: true });
    log.info('admin account ready');
  }

  async function init() {
    const conf = await rpc('api_config');          // fails fast if the schema is missing
    state.platformFee = Number(conf.platformFee);
    state.lowMax = Number(conf.lowRatingMax);
    state.removeAt = Number(conf.lowRatingRemoveAt);
    await ensureBuckets();
    await bootstrapAdmin();
    checkModerationAtStartup();
    warmUp();
  }

  /** Not awaited: gets the first visitor's page as fast as everyone else's. */
  function warmUp() {
    refreshOauthProviders().catch(() => { });
    for (const f of Object.keys(ASSET_TYPES)) {
      const a = loadAsset(f);
      if (a) for (const enc of ['br', 'gzip']) if (!a.enc[enc]) a.enc[enc] = compress(enc, a.raw, 9).catch(() => null);
    }
  }

  /** One live Gemini call at start-up, so a broken moderation key or model shows up in the log immediately instead of never. */
  function checkModerationAtStartup() {
    if (!moderator.probe || !moderator.status().ai) {
      if (cfg.moderationEnabled) log.warn('moderation: no Gemini key (MODERATION_API_KEY / GEMINI_API_KEY), so only the local word list is used.');
      return;
    }
    moderator.probe().then(r => {
      if (r.ok) log.info(`moderation: Gemini is answering (${r.model}, ${r.ms} ms)${r.flaggedTestText ? '' : ' but did not flag the test sentence, review the prompt'}`);
      else log.warn(`moderation: Gemini check FAILED: ${r.error}. Messages and reviews only get the local word list until this is fixed. GET /api/health?probe=1 shows the details.`);
    }).catch(e => log.warn('moderation start-up check crashed:', e.message || e));
  }

  return { app, init, config: cfg, _moderator: moderator };
}

/* ============================================================================
 * Start
 * ========================================================================= */

async function start() {
  const { app, init, config } = createApp();
  try {
    await init();
  } catch (e) {
    log.error('Start-up check failed:', e.message || e);
    log.error('Did you run supabase_schema.sql in the Supabase SQL editor, and are the keys in .env correct?');
    process.exit(1);
  }
  const server = app.listen(config.port, () => {
    log.info(`SkillLink listening on http://localhost:${config.port}`);
    log.info(gemini.isConfigured() ? `AI: Gemini enabled (${gemini.status().models.join(', ')})` : 'AI: GEMINI_API_KEY not set, using built-in fallbacks');
    if (!fs.existsSync(path.resolve(__dirname, '..', config.appHtml))) log.warn(`${config.appHtml} not found next to the app root, so the web page will not be served.`);
  });
  server.requestTimeout = 60000;
  server.headersTimeout = 20000;      // slow-loris: do not let a client dribble headers forever
  server.keepAliveTimeout = 5000;
  const stop = () => { log.info('shutting down'); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 10000).unref(); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

process.on('unhandledRejection', e => log.error('unhandled rejection:', e && e.stack || e));
process.on('uncaughtException', e => { log.error('uncaught exception:', e && e.stack || e); process.exit(1); });

if (require.main === module) start();

module.exports = { createApp, start, _internals: { splitLocation, haversineKm, findCoords, whenLabel, sniffImage, shiftDate, isOpenDay, mapDbError, ApiError } };