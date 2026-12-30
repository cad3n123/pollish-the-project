// Elements
const $main = document.querySelector('main');
/* Rebuilt by applySlides() when the bucket carries a slide list, so `let`.
   Until then these are the two in the markup, bound below exactly as before. */
let $$slides = Array.from(document.querySelectorAll('.slide'));
/* Looked up by class, not by index - the slides get reordered from time to
   time and only this one carries a sound. */
const $rareroomSlide = document.querySelector('.slide.rareroom');
const $albumSlide = document.querySelector('.slide.album');
const $emailInput = document.getElementById('mce-EMAIL');
const $emailPlaceholderImage = document.getElementById('email-placeholder');
const $countrySelect = document.getElementById('mce-COUNTRY');
const $countryPlaceholder = document.getElementById('country-placeholder');
const $newsletterForm = document.getElementById('mc-embedded-subscribe-form');
const [$socialMediaIcons] = ['social-media-icons'].map((id) =>
  document.getElementById(id)
);
const [$listenBtn, $watchBtn] = ['listen', 'watch'].map((name) =>
  document.getElementById(`${name}-btn`)
);

// Constant Vars
const volume = 0.35;
/* Smart link for the album - fans out to whichever store or service they use. */
const ALBUM_URL = 'https://orcd.co/pollish-ayearhaspast';
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
const gainNode = audioCtx.createGain();

// Global Vars
let flashingInterval = null;
let index = 0;
let currentSource;
let timeout;
let clickBuffer;
let pollishBuffer;
let source;
let linkData = [];

document.documentElement.classList.replace('no-js', 'js');

/* The year in the markup is only a fallback for when this doesn't run. */
document.getElementById('copyright-year').textContent =
  new Date().getFullYear();

document.addEventListener('DOMContentLoaded', async () => {
  setCountryList();

  (async () => {
    await fetchLinkData();
    applySlides();
    loadYoutubePreviews();
    setNavLinks();
    setSocialLinks();
    /* After applySlides, so the curtain waits on the art that is actually going
       to be on screen rather than on the markup copies it just replaced. */
    removeCurtainAfterImagesLoad();
  })();

  const square = document.getElementById('square');
  index = $$slides.findIndex((slide) => slide.classList.contains('active'));

  gainNode.connect(audioCtx.destination);
  gainNode.gain.value = volume;

  fetch('./audios/slide_click.m4a')
    .then((resp) => resp.arrayBuffer())
    .then((data) => audioCtx.decodeAudioData(data))
    .then((buffer) => {
      clickBuffer = buffer;
    });

  fetch('./audios/pollish.m4a')
    .then((resp) => resp.arrayBuffer())
    .then((data) => audioCtx.decodeAudioData(data))
    .then((buffer) => {
      pollishBuffer = buffer;
    });

  /**
   *
   * @param {string} morse
   * @returns {Array[Array[number]]}
   */
  function morseTiming(morse) {
    const dot = 120;
    const dash = 240;
    const letterGap = 120;

    morse += ' ';
    let times = [];
    for (let i = 0; i < morse.length - 1; i++) {
      let char = morse[i];
      let nextChar = morse[i + 1];
      let length1 = char == '.' ? dot / 2 : dash / 2;
      let length2 = length1 + (nextChar == ' ' ? letterGap : 0);
      times.push([length1, length2]);

      if (nextChar == ' ') {
        i++;
      }
    }

    return times;
  }

  async function flashMorseCode(times) {
    let i = 0;
    let j = 0;
    const startDate = Date.now();
    let offset = 0;

    square.classList.add('translucent');

    flashingInterval = setInterval(() => {
      const currentDate = Date.now();

      while (currentDate - (startDate + offset) > times[i][j]) {
        offset += times[i][j];
        if (j == 0) {
          square.classList.remove('translucent');
        } else if (i + 1 >= times.length) {
          square.classList.remove('translucent');
          clearInterval(flashingInterval);
          flashingInterval = null;
          break;
        } else {
          square.classList.add('translucent');
          i++;
        }
        j = 1 - j;
      }
    }, 1);
  }

  async function playRareroom() {
    const MORSE = '.-. .- .-. . .-. --- --- --';

    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }

    square.classList.remove('translucent');
    if (flashingInterval) {
      clearInterval(flashingInterval);
      flashingInterval = null;
    }

    stopCurrentSound();

    // Fetch and decode the audio file
    const response = await fetch('/audios/RAREROOM MORSE.m4a');
    const arrayBuffer = await response.arrayBuffer();
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);

    // Create audio source and connect to destination
    const source = audioCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(gainNode);
    currentSource = source;

    // Schedule playback a short moment into the future
    const startTime = audioCtx.currentTime + 0.3; // small delay for sync
    source.start(startTime);

    // Schedule the flashing to start in sync
    const delayMs = (startTime - audioCtx.currentTime) * 1000;
    setTimeout(() => {
      square.classList.remove('translucent');
      if (flashingInterval) {
        clearInterval(flashingInterval);
        flashingInterval = null;
      }
      flashMorseCode(morseTiming(MORSE));
    }, delayMs);

    currentAudioBufferSource = source;
  }

  document.getElementById('next').addEventListener('click', incrementSlides);

  document.getElementById('prev').addEventListener('click', decrementSlides);

  if ($rareroomSlide) {
    $rareroomSlide.addEventListener('click', playRareroom);
  }
  if ($albumSlide) {
    $albumSlide.addEventListener('click', () => {
      window.open(ALBUM_URL, '_blank', 'noopener');
    });
  }
  $watchBtn.addEventListener('click', (event) => {
    event.preventDefault();
    scrollToVideos();
  });

  /* ---------------------------------------------------------------------- */

  /* The slideshow, when the bucket says what it should be.

     The two slides in index.html stay the fallback: if the file carries no
     `slides` (or the fetch failed, or every entry is unusable) nothing here
     runs and the page behaves exactly as it did before this existed. Only a
     real list replaces them.

     Lives inside DOMContentLoaded because a slide's click may need
     playRareroom, which is a closure over `square` and the audio graph. */
  function applySlides() {
    const slides = Array.isArray(linkData.slides) ? linkData.slides : null;
    if (!slides || !slides.length) return;

    // An entry with no picture has nothing to show; drop it rather than
    // rendering an empty frame.
    const usable = slides.filter((s) => s && safeUrl(s.image));
    if (!usable.length) return;

    const $slideshow = document.getElementById('slideshow');
    if (!$slideshow) return;

    $$slides.forEach(($slide) => $slide.remove());

    $$slides = usable.map((slide, i) => {
      const $slide = document.createElement('div');
      $slide.className = 'slide pink-swap';
      // The hover crossfade needs a second image. Without one the slide
      // deepens its own shadow instead, the way the RAREROOM mark always has.
      if (!slide.hover && !slide.pinkHover) $slide.classList.add('no-hover');
      if (i === 0) $slide.classList.add('active');
      // Carried in the data, not editable in the hub: the album art has always
      // sat a notch bigger than the rest and reordering should not lose that.
      if (slide.scale) $slide.style.scale = String(slide.scale);

      const $art = document.createElement('img');
      $art.className = 'art';
      $art.src = safeUrl(slide.image);
      $art.alt = slide.alt || '';
      $slide.appendChild($art);

      /* Two ways to get a hover copy. `pinkHover` is the usual one: the same
         picture again, tinted by the duotone filter in index.html, so the hub
         uploads one file and the pink can never drift from the base. `hover` is
         the older way, a second uploaded picture, kept working for slides that
         carry hand-made art. */
      const hoverSrc = slide.pinkHover ? slide.image : slide.hover;
      if (hoverSrc) {
        const $hover = document.createElement('img');
        $hover.className = slide.pinkHover ? 'art-hover pink' : 'art-hover';
        $hover.src = safeUrl(hoverSrc);
        $hover.alt = '';
        $hover.setAttribute('aria-hidden', 'true');
        $slide.appendChild($hover);
      }

      const slideHref = safeUrl(slide.link);
      if (slideHref) {
        $slide.addEventListener('click', () => {
          window.open(slideHref, '_blank', 'noopener');
        });
      } else if (slide.sound === 'rareroom') {
        $slide.addEventListener('click', playRareroom);
      }

      $slideshow.appendChild($slide);
      return $slide;
    });

    index = 0;
  }
});
function playBuffer(buffer) {
  if (!buffer) return;
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  stopCurrentSound();
  source = audioCtx.createBufferSource();
  source.buffer = buffer;
  source.connect(audioCtx.destination);
  source.start(0);
  currentSource = source;
}
function playPollish() {
  playBuffer(pollishBuffer);
}
function stopCurrentSound() {
  if (currentSource) {
    try {
      currentSource.stop();
    } catch (e) { }
    currentSource = null;
  }
  if (source) {
    source.onended = () => { };
  }
}
function showSlide(i) {
  stopCurrentSound();
  square.classList.remove('translucent');
  if (flashingInterval) {
    clearInterval(flashingInterval);
    flashingInterval = null;
  }
  $$slides.forEach((slide) => slide.classList.remove('active'));
  clearTimeout(timeout);
  square.classList.add('translucent');
  timeout = setTimeout(() => {
    $$slides[i].classList.add('active');
    square.classList.remove('translucent');
    playClick();
  }, 150);
}
function playClick() {
  playBuffer(clickBuffer);
}
function incrementSlides() {
  index = (index + 1) % $$slides.length;
  showSlide(index);
}
function decrementSlides() {
  index = (index - 1 + $$slides.length) % $$slides.length;
  showSlide(index);
}
/* ISO 3166-1, already in alphabetical order.

   This list used to be fetched from restcountries.com, which no longer works
   from a browser. Two separate reasons, either one fatal: v3.1 is deprecated
   and now answers every request with a "please migrate" error, and the
   endpoint 301s to a second host whose redirect response carries no CORS
   header, so the request is blocked before it even arrives. The dropdown was
   left holding only the three countries hard-coded in the markup, and nothing
   said so — the fetch failed silently.

   Kept here instead: no third-party call to go stale, and the options are in
   the DOM on the first frame. */
const COUNTRIES = [
  'Afghanistan', 'Åland Islands', 'Albania', 'Algeria', 'American Samoa',
  'Andorra', 'Angola', 'Anguilla', 'Antarctica', 'Antigua and Barbuda',
  'Argentina', 'Armenia', 'Aruba', 'Australia', 'Austria', 'Azerbaijan',
  'Bahamas', 'Bahrain', 'Bangladesh', 'Barbados', 'Belarus', 'Belgium',
  'Belize', 'Benin', 'Bermuda', 'Bhutan', 'Bolivia',
  'Bonaire, Sint Eustatius and Saba', 'Bosnia and Herzegovina', 'Botswana',
  'Bouvet Island', 'Brazil', 'British Indian Ocean Territory',
  'Brunei Darussalam', 'Bulgaria', 'Burkina Faso', 'Burundi', 'Cabo Verde',
  'Cambodia', 'Cameroon', 'Canada', 'Cayman Islands',
  'Central African Republic', 'Chad', 'Chile', 'China', 'Christmas Island',
  'Cocos (Keeling) Islands', 'Colombia', 'Comoros', 'Congo',
  'Congo, The Democratic Republic of the', 'Cook Islands', 'Costa Rica',
  'Côte d\'Ivoire', 'Croatia', 'Cuba', 'Curaçao', 'Cyprus', 'Czechia',
  'Denmark', 'Djibouti', 'Dominica', 'Dominican Republic', 'Ecuador', 'Egypt',
  'El Salvador', 'Equatorial Guinea', 'Eritrea', 'Estonia', 'Eswatini',
  'Ethiopia', 'Falkland Islands (Malvinas)', 'Faroe Islands', 'Fiji',
  'Finland', 'France', 'French Guiana', 'French Polynesia',
  'French Southern Territories', 'Gabon', 'Gambia', 'Georgia', 'Germany',
  'Ghana', 'Gibraltar', 'Greece', 'Greenland', 'Grenada', 'Guadeloupe',
  'Guam', 'Guatemala', 'Guernsey', 'Guinea', 'Guinea-Bissau', 'Guyana',
  'Haiti', 'Heard Island and McDonald Islands',
  'Holy See (Vatican City State)', 'Honduras', 'Hong Kong', 'Hungary',
  'Iceland', 'India', 'Indonesia', 'Iran', 'Iraq', 'Ireland', 'Isle of Man',
  'Israel', 'Italy', 'Jamaica', 'Japan', 'Jersey', 'Jordan', 'Kazakhstan',
  'Kenya', 'Kiribati', 'Kuwait', 'Kyrgyzstan', 'Laos', 'Latvia', 'Lebanon',
  'Lesotho', 'Liberia', 'Libya', 'Liechtenstein', 'Lithuania', 'Luxembourg',
  'Macao', 'Madagascar', 'Malawi', 'Malaysia', 'Maldives', 'Mali', 'Malta',
  'Marshall Islands', 'Martinique', 'Mauritania', 'Mauritius', 'Mayotte',
  'Mexico', 'Micronesia, Federated States of', 'Moldova', 'Monaco',
  'Mongolia', 'Montenegro', 'Montserrat', 'Morocco', 'Mozambique', 'Myanmar',
  'Namibia', 'Nauru', 'Nepal', 'Netherlands', 'New Caledonia', 'New Zealand',
  'Nicaragua', 'Niger', 'Nigeria', 'Niue', 'Norfolk Island', 'North Korea',
  'North Macedonia', 'Northern Mariana Islands', 'Norway', 'Oman', 'Pakistan',
  'Palau', 'Palestine, State of', 'Panama', 'Papua New Guinea', 'Paraguay',
  'Peru', 'Philippines', 'Pitcairn', 'Poland', 'Portugal', 'Puerto Rico',
  'Qatar', 'Réunion', 'Romania', 'Russian Federation', 'Rwanda',
  'Saint Barthélemy', 'Saint Helena, Ascension and Tristan da Cunha',
  'Saint Kitts and Nevis', 'Saint Lucia', 'Saint Martin (French part)',
  'Saint Pierre and Miquelon', 'Saint Vincent and the Grenadines', 'Samoa',
  'San Marino', 'Sao Tome and Principe', 'Saudi Arabia', 'Senegal', 'Serbia',
  'Seychelles', 'Sierra Leone', 'Singapore', 'Sint Maarten (Dutch part)',
  'Slovakia', 'Slovenia', 'Solomon Islands', 'Somalia', 'South Africa',
  'South Georgia and the South Sandwich Islands', 'South Korea',
  'South Sudan', 'Spain', 'Sri Lanka', 'Sudan', 'Suriname',
  'Svalbard and Jan Mayen', 'Sweden', 'Switzerland', 'Syria', 'Taiwan',
  'Tajikistan', 'Tanzania', 'Thailand', 'Timor-Leste', 'Togo', 'Tokelau',
  'Tonga', 'Trinidad and Tobago', 'Tunisia', 'Türkiye', 'Turkmenistan',
  'Turks and Caicos Islands', 'Tuvalu', 'Uganda', 'Ukraine',
  'United Arab Emirates', 'United Kingdom', 'United States',
  'United States Minor Outlying Islands', 'Uruguay', 'Uzbekistan', 'Vanuatu',
  'Venezuela', 'Vietnam', 'Virgin Islands, British', 'Virgin Islands, U.S.',
  'Wallis and Futuna', 'Western Sahara', 'Yemen', 'Zambia', 'Zimbabwe',
];

function setCountryList() {
  const select = document.querySelector("select[name='COUNTRY']");
  if (!select) return;

  /* The markup ships United States so the field still works if this never
     runs. It comes out here so the full list doesn't name it twice. The empty
     "select your country" option has no value and stays. */
  [...select.querySelectorAll('option')]
    .filter((option) => option.value)
    .forEach((option) => option.remove());

  const fragment = document.createDocumentFragment();
  COUNTRIES.forEach((name) => {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = name;
    fragment.appendChild(option);
  });
  select.appendChild(fragment);
}
function openNewsletterForm() {
  document.getElementById('shadow').classList.add('active');
  document.getElementById('mc_embed_shell').classList.add('active');
  document.documentElement.style.overflow = 'hidden';
}
function closeNewsletterForm() {
  document.getElementById('shadow').classList.remove('active');
  document.getElementById('mc_embed_shell').classList.remove('active');
  document.documentElement.style.overflow = 'auto';
}
/* Hand-rolled rather than `behavior: 'smooth'` - the native version gets
   cut short by anything that touches the scroll position mid-flight. */
function animateScrollTo(target, duration) {
  const start = window.scrollY;
  const distance = target - start;
  const startTime = performance.now();

  function scrollStep(timestamp) {
    const progress = Math.min((timestamp - startTime) / duration, 1);
    window.scrollTo(0, start + distance * progress);
    if (progress < 1) {
      requestAnimationFrame(scrollStep);
    }
  }

  requestAnimationFrame(scrollStep);
}

/* The logo took over the pollish sound when the lady left the carousel. */
document.getElementById('logo').addEventListener('click', () => {
  playPollish();
  animateScrollTo(0, 200);
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowRight') {
    incrementSlides();
  } else if (event.key === 'ArrowLeft') {
    decrementSlides();
  }
});
$emailInput.addEventListener('input', () => {
  if ($emailInput.value.trim() === '') {
    $emailPlaceholderImage.style.display = 'block';
  } else {
    $emailPlaceholderImage.style.display = 'none';
  }
});
$countrySelect.addEventListener('change', () => {
  if ($countrySelect.value === '') {
    $countryPlaceholder.style.display = 'block';
  } else {
    $countryPlaceholder.style.display = 'none';
  }
});
function removeCurtainAfterImagesLoad() {
  const $$images = [...document.querySelectorAll('img')];

  /* Resolve on error as well as on load. Slide art now comes from the bucket,
     where a since-deleted file answers 404 - and a 404 fires `error`, never
     `onload`, which would have left the curtain down over a working page.
     The timeout is the same guarantee for an image that simply never answers. */
  const proms = $$images.map(($image) => {
    if ($image.complete) {
      return Promise.resolve();
    }
    return new Promise((res) => {
      $image.addEventListener('load', res, { once: true });
      $image.addEventListener('error', res, { once: true });
    });
  });

  const lift = () =>
    document.getElementById('curtain').classList.remove('active');

  Promise.race([
    Promise.all(proms),
    new Promise((res) => setTimeout(res, 8000)),
  ]).then(lift);
}
/* Everything in the bucket file is a URL somebody typed, and every one of them
   ends up in an href, a src, or window.open. Nothing but http(s) is allowed
   through: a `javascript:` URL in an href runs on click, and `data:` can carry
   a whole page.

   Nobody but a signed-in editor can write that file, so this is not plugging a
   hole that is open today - it is making sure a stolen editor password stays a
   defacement and does not become script running on everyone who visits.

   Relative paths still work: they resolve against the page, which is http(s).
   An unusable value comes back as '' so the caller can drop the element
   rather than render a dead one. */
function safeUrl(value) {
  if (typeof value !== 'string') return '';
  const raw = value.trim();
  if (!raw) return '';
  try {
    const { protocol } = new URL(raw, window.location.href);
    return protocol === 'https:' || protocol === 'http:' ? raw : '';
  } catch {
    return '';
  }
}

async function fetchLinkData() {
  const S3_URL =
    'https://rareroom-bucket.s3.us-east-2.amazonaws.com/pollish/data.json';

  try {
    const response = await fetch(S3_URL, { cache: 'no-store' });
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    const data = await response.json();
    linkData = data;
  } catch (err) {
    console.error('Failed to fetch data:', err);
  }
}
/* The page always reserves this many video slots, even when the bucket data
   carries fewer links (or drops the youtube-links key altogether) — a slot
   with no link behind it renders as a "soon" placeholder rather than
   collapsing the section. */
const MIN_YOUTUBE_PREVIEWS = 2;

/* The bucket data carries whatever URL was copied out of YouTube - a watch
   link, a share link, or an already-embeddable one. Only /embed/ URLs can go
   in an iframe, so pull the video id out and rebuild the link around it,
   keeping any query params (start time, si, ...) that came with it. */
/* The only hosts whose pages may be framed here. An <iframe src> is a whole
   document running in the page, so unlike the href guard this is a allowlist
   rather than a scheme check: anything that is not recognisably a YouTube
   video comes back as '' and the slot renders as "soon" instead. */
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be',
  'www.youtu.be',
]);

/* A YouTube id is 11 characters of [A-Za-z0-9_-]; checking that stops a path
   segment like "../something" being pasted into the embed URL. */
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

function toYoutubeEmbedUrl(link) {
  let url;
  try {
    url = new URL(String(link ?? '').trim());
  } catch {
    return '';
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
  if (!YOUTUBE_HOSTS.has(url.hostname)) return '';

  let id = null;
  if (url.hostname.endsWith('youtu.be')) {
    id = url.pathname.slice(1);
  } else if (url.pathname === '/watch') {
    id = url.searchParams.get('v');
    url.searchParams.delete('v');
  } else if (url.pathname.startsWith('/shorts/')) {
    id = url.pathname.slice('/shorts/'.length);
  } else if (url.pathname.startsWith('/embed/')) {
    // Already an embed link, which is what the old bucket entries carried.
    id = url.pathname.slice('/embed/'.length);
  } else {
    return '';
  }

  if (!YOUTUBE_ID.test(id || '')) return '';

  return `https://www.youtube.com/embed/${id}${url.search}`;
}

function loadYoutubePreviews() {
  const links = linkData['youtube-links'] || [];
  const count = Math.max(links.length, MIN_YOUTUBE_PREVIEWS);

  for (let i = 0; i < count; i++) {
    const $videoContainer = document.createElement('div');
    $videoContainer.classList.add('video-container');

    const embed = toYoutubeEmbedUrl(links[i]);
    if (embed) {
      const $iframe = document.createElement('iframe');
      $iframe.src = embed;
      $iframe.allowFullscreen = true;
      $videoContainer.appendChild($iframe);
    } else {
      $videoContainer.classList.add('video-placeholder');
      $videoContainer.textContent = 'soon';
    }

    $main.appendChild($videoContainer);
  }
}
function setNavLinks() {
  [
    {
      $a: $listenBtn,
      link: linkData.listen,
    },
  ].forEach(({ $a, link }) => {
    const href = safeUrl(link);
    if (!href) {
      $a.removeAttribute('href');
      return;
    }
    $a.href = href;
    $a.target = '_blank';
    $a.rel = 'noopener noreferrer';
  });
}
/* Watch no longer leaves the site - it walks the page down to the videos,
   which live in <main> directly under the slideshow. Stops a little short of
   <main>'s top edge so the first video isn't flush against the viewport. */
const VIDEO_SCROLL_PADDING = 48;

function scrollToVideos() {
  const target =
    window.scrollY + $main.getBoundingClientRect().top - VIDEO_SCROLL_PADDING;
  animateScrollTo(Math.max(target, 0), 250);
}
function setSocialLinks() {
  const $$socials = [...$socialMediaIcons.querySelectorAll('a')];

  const socialLinks = linkData['social-links'];
  if (socialLinks === undefined) {
    return;
  }

  for (const social in socialLinks) {
    const $social = $$socials.find(($social) =>
      $social.classList.contains(social)
    );
    const href = safeUrl(socialLinks[social]);

    if (social === undefined || !href || $social === undefined) {
      continue;
    }

    $social.href = href;
  }
  $$socials.forEach(($social) => {
    if ($social.href === '' || $social.href === undefined) {
      $social.style.display = 'none';
    }
  });
}
