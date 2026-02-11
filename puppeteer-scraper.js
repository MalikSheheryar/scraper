// ============================================================================
// BULLETPROOF GOOGLE MAPS CATEGORY SCRAPER v3.0
// ============================================================================
// Features:
// - Network request interception (catches API responses)
// - Stealth mode (avoids bot detection)
// - 8 extraction strategies with fallbacks
// - Comprehensive logging for debugging
// - Handles Google's SPA architecture
// ============================================================================

const express = require('express')
const puppeteer = require('puppeteer-extra')
const StealthPlugin = require('puppeteer-extra-plugin-stealth')

// Enable stealth mode to avoid detection
puppeteer.use(StealthPlugin())

const app = express()
const PORT = process.env.PORT || 3001

app.use(express.json({ limit: '10mb' }))
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*')
  res.header('Access-Control-Allow-Headers', 'Content-Type')
  res.header('Access-Control-Allow-Methods', 'POST, GET, OPTIONS')
  next()
})

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Recursively search for category in nested objects (API responses)
 */
function findCategoryInObject(obj, depth = 0, path = '') {
  if (depth > 15) return null // Prevent infinite recursion
  if (!obj || typeof obj !== 'object') return null

  // Known category field patterns in Google Maps API
  const categoryFields = [
    'category',
    'categories',
    'type',
    'types',
    'primaryType',
    'businessType',
    'placeType',
    'gcid_category',
    'primaryCategory',
    'normalized_category',
    'localizedCategory',
    'title',
    'subtitle',
  ]

  // Check direct fields
  for (const field of categoryFields) {
    if (obj[field]) {
      const value = obj[field]

      // String value
      if (typeof value === 'string') {
        const cleaned = value.trim()
        if (
          cleaned.length > 2 &&
          cleaned.length < 100 &&
          !cleaned.startsWith('http') &&
          !cleaned.includes('ChIJ')
        ) {
          console.log(
            `   🎯 [API-PARSE] Found in field "${field}" at path: ${path}`,
          )
          console.log(`   📝 [API-PARSE] Value: "${cleaned}"`)
          return cleaned
        }
      }

      // Array value
      if (Array.isArray(value) && value.length > 0) {
        const firstItem =
          typeof value[0] === 'string'
            ? value[0]
            : value[0]?.name || value[0]?.displayName
        if (firstItem && typeof firstItem === 'string') {
          const cleaned = firstItem.trim()
          if (cleaned.length > 2 && cleaned.length < 100) {
            console.log(
              `   🎯 [API-PARSE] Found in array "${field}[0]" at path: ${path}`,
            )
            console.log(`   📝 [API-PARSE] Value: "${cleaned}"`)
            return cleaned
          }
        }
      }
    }
  }

  // Recursively search arrays
  if (Array.isArray(obj)) {
    for (let i = 0; i < Math.min(obj.length, 20); i++) {
      const result = findCategoryInObject(obj[i], depth + 1, `${path}[${i}]`)
      if (result) return result
    }
  }

  // Recursively search objects
  for (const key in obj) {
    if (obj.hasOwnProperty(key) && key !== 'photos' && key !== 'reviews') {
      const result = findCategoryInObject(obj[key], depth + 1, `${path}.${key}`)
      if (result) return result
    }
  }

  return null
}

/**
 * Clean and validate category text
 */
function cleanCategory(text) {
  if (!text || typeof text !== 'string') return null

  let cleaned = text.trim()

  // Remove common noise
  cleaned = cleaned.replace(/^·\s*/, '').replace(/\s*·$/, '')
  cleaned = cleaned.replace(/^\|\s*/, '').replace(/\s*\|$/, '')

  // Validation
  if (cleaned.length < 3 || cleaned.length > 100) return null
  if (/^\d+$/.test(cleaned)) return null // Just numbers
  if (cleaned.includes('★')) return null // Rating
  if (cleaned.includes('@')) return null // Email
  if (cleaned.startsWith('http')) return null // URL
  if (/\d{3,}/.test(cleaned)) return null // Phone number

  // Common non-category terms
  const skipTerms = [
    'directions',
    'save',
    'share',
    'nearby',
    'send to phone',
    'website',
    'menu',
    'order',
    'call',
    'hours',
    'overview',
    'reviews',
    'photos',
    'about',
    'updates',
  ]
  if (skipTerms.some((term) => cleaned.toLowerCase() === term)) return null

  return cleaned
}

// ============================================================================
// HEALTH CHECK ENDPOINT
// ============================================================================

app.get('/', (req, res) => {
  res.json({
    status: 'online',
    service: 'Google Maps Category Scraper',
    version: '3.0.0',
    features: [
      'Network Request Interception',
      'Stealth Mode (Anti-Detection)',
      '8 Extraction Strategies',
      'Comprehensive Logging',
      'SPA Support',
    ],
    uptime: process.uptime(),
  })
})

// ============================================================================
// MAIN SCRAPING ENDPOINT
// ============================================================================

app.post('/scrape', async (req, res) => {
  const { url } = req.body
  const startTime = Date.now()

  console.log('\n' + '═'.repeat(80))
  console.log('🚀 [SCRAPER] NEW REQUEST INITIATED')
  console.log('═'.repeat(80))
  console.log(`📍 [TARGET] ${url}`)
  console.log(`🕐 [TIME] ${new Date().toISOString()}`)
  console.log('═'.repeat(80) + '\n')

  if (!url) {
    console.log('❌ [ERROR] No URL provided\n')
    return res.status(400).json({
      error: 'URL is required',
      usage: 'POST /scrape with body: { "url": "https://maps.google.com/..." }',
    })
  }

  let browser
  const interceptedCategories = []
  let foundCategory = null

  try {
    // ========================================================================
    // PHASE 1: BROWSER SETUP
    // ========================================================================
    console.log('┌─ PHASE 1: BROWSER INITIALIZATION')
    console.log('│')
    console.log('│  🌐 [BROWSER] Launching Chromium with stealth mode...')

    browser = await puppeteer.launch({
      headless: 'new',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-web-security',
        '--disable-features=IsolateOrigins,site-per-process',
        '--disable-blink-features=AutomationControlled',
        '--disable-infobars',
        '--window-size=1920,1080',
        '--start-maximized',
      ],
      defaultViewport: {
        width: 1920,
        height: 1080,
      },
    })

    console.log('│  ✅ [BROWSER] Launched successfully')
    console.log('│')

    const page = await browser.newPage()

    // Set realistic headers
    await page.setExtraHTTPHeaders({
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept-Encoding': 'gzip, deflate, br',
      Accept:
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,image/apng,*/*;q=0.8',
      'Upgrade-Insecure-Requests': '1',
      Referer: 'https://www.google.com/',
    })

    console.log('│  ✅ [HEADERS] Set realistic browser headers')

    // Block unnecessary resources to speed up loading
    console.log(
      '│  🚫 [OPTIMIZATION] Blocking heavy resources (images, fonts, media)...',
    )
    await page.setRequestInterception(true)

    page.on('request', (request) => {
      const url = request.url()
      const resourceType = request.resourceType()

      // Block heavy resources that we don't need
      if (['image', 'stylesheet', 'font', 'media'].includes(resourceType)) {
        request.abort()
        return
      }

      // Log API requests
      if (url.includes('/maps/api/') || url.includes('google.com/maps')) {
        console.log(`│  📤 [REQUEST] ${url.substring(0, 100)}...`)
      }

      request.continue()
    })

    console.log('│  ✅ [OPTIMIZATION] Resource blocking enabled')
    console.log('└─ PHASE 1 COMPLETE\n')

    // ========================================================================
    // PHASE 2: NETWORK INTERCEPTION SETUP
    // ========================================================================
    console.log('┌─ PHASE 2: NETWORK INTERCEPTION SETUP')
    console.log('│')
    console.log('│  🔌 [NETWORK] Setting up response interceptors...')

    // Intercept responses
    page.on('response', async (response) => {
      const url = response.url()
      const status = response.status()

      try {
        // Target Google Maps API endpoints
        if (
          url.includes('photometa') ||
          url.includes('/maps/api/js/') ||
          url.includes('preview/place') ||
          url.includes('locationdata')
        ) {
          console.log(`│  📥 [RESPONSE] ${status} - ${url.substring(0, 80)}...`)

          const contentType = response.headers()['content-type'] || ''

          // Try to parse JSON responses
          if (
            contentType.includes('json') ||
            contentType.includes('javascript')
          ) {
            try {
              const text = await response.text()

              // Remove JSONP wrapper if present
              let jsonText = text.replace(/^[^{[]*/, '').replace(/[^}\]]*$/, '')

              // Try to parse
              const data = JSON.parse(jsonText)

              console.log(
                `│  🔍 [PARSING] Searching API response for category...`,
              )
              const category = findCategoryInObject(data)

              if (category) {
                const cleaned = cleanCategory(category)
                if (cleaned && !interceptedCategories.includes(cleaned)) {
                  interceptedCategories.push(cleaned)
                  console.log(
                    `│  ✨ [SUCCESS] Category found via network: "${cleaned}"`,
                  )
                }
              }
            } catch (e) {
              // Not valid JSON or parsing failed - that's okay
            }
          }
        }
      } catch (e) {
        // Response reading failed - continue
      }
    })

    console.log('│  ✅ [NETWORK] Interception active')
    console.log('└─ PHASE 2 COMPLETE\n')

    // ========================================================================
    // PHASE 3: PAGE NAVIGATION
    // ========================================================================
    console.log('┌─ PHASE 3: PAGE NAVIGATION')
    console.log('│')
    console.log('│  🌍 [NAVIGATION] Loading Google Maps page...')

    try {
      // Try multiple navigation strategies
      await page.goto(url, {
        waitUntil: 'load',
        timeout: 90000, // Increased to 90 seconds
      })
      console.log('│  ✅ [NAVIGATION] Page loaded with "load" event')
    } catch (navError) {
      console.log(
        '│  ⚠️  [NAVIGATION] "load" event timeout, trying alternative...',
      )

      try {
        // Fallback: try with networkidle0
        await page.goto(url, {
          waitUntil: 'networkidle0',
          timeout: 90000,
        })
        console.log('│  ✅ [NAVIGATION] Page loaded with "networkidle0"')
      } catch (navError2) {
        console.log(
          '│  ⚠️  [NAVIGATION] "networkidle0" timeout, trying last resort...',
        )

        // Last resort: just navigate and don't wait for events
        try {
          await page.goto(url, {
            waitUntil: 'domcontentloaded',
            timeout: 120000, // 2 minutes max
          })
          console.log('│  ✅ [NAVIGATION] Page loaded with "domcontentloaded"')
        } catch (navError3) {
          console.log('│  ❌ [NAVIGATION] All navigation strategies failed')
          console.log('│  📋 [ERROR] ' + navError3.message)

          // Try to continue anyway - the page might be partially loaded
          console.log(
            '│  ⚡ [FALLBACK] Attempting to continue with partial load...',
          )
        }
      }
    }

    console.log('│')
    console.log('│  ⏳ [WAIT] Allowing SPA to render (12 seconds)...')

    await page.waitForTimeout(12000) // Increased wait time

    console.log('│  ✅ [WAIT] Render complete')
    console.log('└─ PHASE 3 COMPLETE\n')

    // ========================================================================
    // PHASE 4: DOM EXTRACTION STRATEGIES
    // ========================================================================
    console.log('┌─ PHASE 4: DOM EXTRACTION (8 STRATEGIES)')
    console.log('│')

    // STRATEGY 1: Category button in left panel
    console.log('│  🔍 [STRATEGY-1] Searching category buttons...')
    foundCategory = await page.evaluate(() => {
      const selectors = [
        'button[jsaction*="category"]',
        'button[data-item-id*="authority"]',
        'button.DkEaL',
        'div[role="main"] button',
      ]

      for (const selector of selectors) {
        const elements = document.querySelectorAll(selector)
        console.log(
          `     [EVAL] Checking "${selector}": ${elements.length} found`,
        )

        for (const el of elements) {
          const text = el.textContent?.trim()
          if (text && text.length > 2 && text.length < 80) {
            const rect = el.getBoundingClientRect()
            if (rect.top > 0 && rect.top < 600 && rect.left < 500) {
              console.log(`     [EVAL] Candidate: "${text}" at top=${rect.top}`)

              // Filter out obvious non-categories
              if (
                !text.includes('★') &&
                !text.includes('·') &&
                !text.match(/^\d+/) &&
                !text.includes('@') &&
                !text.toLowerCase().includes('direction') &&
                !text.toLowerCase().includes('save') &&
                !text.toLowerCase().includes('share')
              ) {
                return text
              }
            }
          }
        }
      }
      return null
    })

    if (foundCategory) {
      foundCategory = cleanCategory(foundCategory)
      if (foundCategory) {
        console.log(`│  ✅ [STRATEGY-1] SUCCESS: "${foundCategory}"`)
        await browser.close()
        const duration = Date.now() - startTime
        console.log(`│\n└─ EXTRACTION COMPLETE (${duration}ms)\n`)
        return res.json({
          category: foundCategory,
          method: 'dom_button',
          confidence: 'high',
          extractionTime: duration,
        })
      }
    }
    console.log('│  ⚠️  [STRATEGY-1] No category found')
    console.log('│')

    // STRATEGY 2: Page title parsing
    console.log('│  🔍 [STRATEGY-2] Parsing page title...')
    foundCategory = await page.evaluate(() => {
      const title = document.title
      console.log(`     [EVAL] Page title: "${title}"`)

      // Format: "Name - Category - Location"
      const parts = title.split(' - ')
      if (parts.length >= 2) {
        const candidate = parts[1].trim()
        if (!candidate.includes('Google Maps') && candidate.length > 2) {
          console.log(`     [EVAL] Extracted: "${candidate}"`)
          return candidate
        }
      }

      // Alternative format with ·
      const dotParts = title.split(' · ')
      if (dotParts.length >= 2) {
        return dotParts[1].trim()
      }

      return null
    })

    if (foundCategory) {
      foundCategory = cleanCategory(foundCategory)
      if (foundCategory) {
        console.log(`│  ✅ [STRATEGY-2] SUCCESS: "${foundCategory}"`)
        await browser.close()
        const duration = Date.now() - startTime
        console.log(`│\n└─ EXTRACTION COMPLETE (${duration}ms)\n`)
        return res.json({
          category: foundCategory,
          method: 'page_title',
          confidence: 'high',
          extractionTime: duration,
        })
      }
    }
    console.log('│  ⚠️  [STRATEGY-2] No category in title')
    console.log('│')

    // STRATEGY 3: Meta tags
    console.log('│  🔍 [STRATEGY-3] Extracting from meta tags...')
    foundCategory = await page.evaluate(() => {
      const metas = [
        document.querySelector('meta[name="description"]'),
        document.querySelector('meta[property="og:description"]'),
        document.querySelector('meta[property="og:title"]'),
        document.querySelector('meta[name="twitter:description"]'),
      ]

      for (const meta of metas) {
        if (!meta) continue

        const content = meta.getAttribute('content')
        if (!content) continue

        console.log(
          `     [EVAL] Meta content: "${content.substring(0, 100)}..."`,
        )

        // Try different separators
        const separators = ['·', ' - ', ' · ', ' | ', ' — ']

        for (const sep of separators) {
          if (content.includes(sep)) {
            const parts = content.split(sep).map((p) => p.trim())

            // Category is usually the second part
            if (parts.length >= 2 && parts[1]) {
              const candidate = parts[1]
              if (
                !candidate.includes('★') &&
                !candidate.match(/^\d+\.?\d*$/) &&
                !candidate.toLowerCase().includes('review')
              ) {
                console.log(`     [EVAL] Found: "${candidate}"`)
                return candidate
              }
            }
          }
        }
      }
      return null
    })

    if (foundCategory) {
      foundCategory = cleanCategory(foundCategory)
      if (foundCategory) {
        console.log(`│  ✅ [STRATEGY-3] SUCCESS: "${foundCategory}"`)
        await browser.close()
        const duration = Date.now() - startTime
        console.log(`│\n└─ EXTRACTION COMPLETE (${duration}ms)\n`)
        return res.json({
          category: foundCategory,
          method: 'meta_tags',
          confidence: 'medium',
          extractionTime: duration,
        })
      }
    }
    console.log('│  ⚠️  [STRATEGY-3] No category in meta tags')
    console.log('│')

    // STRATEGY 4: Structured data (JSON-LD)
    console.log('│  🔍 [STRATEGY-4] Parsing JSON-LD structured data...')
    foundCategory = await page.evaluate(() => {
      const scripts = document.querySelectorAll(
        'script[type="application/ld+json"]',
      )
      console.log(`     [EVAL] Found ${scripts.length} JSON-LD scripts`)

      for (const script of scripts) {
        try {
          const data = JSON.parse(script.textContent)

          if (
            data['@type'] &&
            data['@type'] !== 'Place' &&
            data['@type'] !== 'LocalBusiness' &&
            data['@type'] !== 'Organization' &&
            data['@type'] !== 'WebSite'
          ) {
            console.log(`     [EVAL] Found @type: "${data['@type']}"`)
            return data['@type']
          }

          if (data.category) {
            const cat = Array.isArray(data.category)
              ? data.category[0]
              : data.category
            console.log(`     [EVAL] Found category: "${cat}"`)
            return cat
          }
        } catch (e) {
          // Invalid JSON
        }
      }
      return null
    })

    if (foundCategory) {
      foundCategory = cleanCategory(foundCategory)
      if (foundCategory) {
        console.log(`│  ✅ [STRATEGY-4] SUCCESS: "${foundCategory}"`)
        await browser.close()
        const duration = Date.now() - startTime
        console.log(`│\n└─ EXTRACTION COMPLETE (${duration}ms)\n`)
        return res.json({
          category: foundCategory,
          method: 'json_ld',
          confidence: 'medium',
          extractionTime: duration,
        })
      }
    }
    console.log('│  ⚠️  [STRATEGY-4] No category in JSON-LD')
    console.log('│')

    // STRATEGY 5: ARIA labels
    console.log('│  🔍 [STRATEGY-5] Checking ARIA labels...')
    foundCategory = await page.evaluate(() => {
      const ariaElements = document.querySelectorAll('[aria-label]')
      console.log(
        `     [EVAL] Found ${ariaElements.length} elements with aria-label`,
      )

      for (const el of ariaElements) {
        const label = el.getAttribute('aria-label')
        const rect = el.getBoundingClientRect()

        if (rect.top > 0 && rect.top < 600 && rect.left < 500) {
          if (label && label.length > 3 && label.length < 80) {
            // Look for category-like patterns
            if (
              label.toLowerCase().includes('category') ||
              label.toLowerCase().includes('type') ||
              label
                .toLowerCase()
                .match(/\b(restaurant|cafe|store|shop|hotel|service)\b/)
            ) {
              console.log(`     [EVAL] Found ARIA label: "${label}"`)
              return label
            }
          }
        }
      }
      return null
    })

    if (foundCategory) {
      foundCategory = cleanCategory(foundCategory)
      if (foundCategory) {
        console.log(`│  ✅ [STRATEGY-5] SUCCESS: "${foundCategory}"`)
        await browser.close()
        const duration = Date.now() - startTime
        console.log(`│\n└─ EXTRACTION COMPLETE (${duration}ms)\n`)
        return res.json({
          category: foundCategory,
          method: 'aria_label',
          confidence: 'low',
          extractionTime: duration,
        })
      }
    }
    console.log('│  ⚠️  [STRATEGY-5] No category in ARIA labels')
    console.log('│')

    // STRATEGY 6: Deep text node scanning
    console.log('│  🔍 [STRATEGY-6] Deep text node traversal...')
    foundCategory = await page.evaluate(() => {
      const walker = document.createTreeWalker(
        document.body,
        NodeFilter.SHOW_TEXT,
        null,
        false,
      )

      const candidates = []
      let node

      while ((node = walker.nextNode())) {
        const text = node.textContent?.trim()
        if (!text || text.length < 3 || text.length > 80) continue

        const parent = node.parentElement
        if (!parent) continue

        const rect = parent.getBoundingClientRect()

        // Focus on left panel, upper area
        if (rect.top > 0 && rect.top < 600 && rect.left < 500) {
          if (
            !text.includes('★') &&
            !text.includes('·') &&
            !text.match(/^\d+$/) &&
            !text.includes('@') &&
            !text.includes('http')
          ) {
            candidates.push({
              text: text,
              top: rect.top,
              left: rect.left,
              tag: parent.tagName,
            })
          }
        }
      }

      console.log(`     [EVAL] Found ${candidates.length} text candidates`)

      // Look for business category keywords
      const categoryKeywords = [
        'marketing',
        'advertising',
        'agency',
        'consultant',
        'consulting',
        'service',
        'services',
        'company',
        'firm',
        'studio',
        'group',
        'restaurant',
        'cafe',
        'coffee',
        'bar',
        'pub',
        'bistro',
        'store',
        'shop',
        'boutique',
        'market',
        'retail',
        'hotel',
        'motel',
        'resort',
        'lodge',
        'inn',
        'clinic',
        'hospital',
        'medical',
        'dental',
        'health',
        'salon',
        'spa',
        'gym',
        'fitness',
        'yoga',
        'school',
        'academy',
        'university',
        'college',
        'training',
        'lawyer',
        'attorney',
        'legal',
        'law',
        'accountant',
        'accounting',
        'tax',
        'financial',
        'real estate',
        'realtor',
        'property',
      ]

      for (const candidate of candidates) {
        const lower = candidate.text.toLowerCase()
        for (const keyword of categoryKeywords) {
          if (lower.includes(keyword)) {
            console.log(
              `     [EVAL] Match: "${candidate.text}" (keyword: ${keyword})`,
            )
            return candidate.text
          }
        }
      }

      return null
    })

    if (foundCategory) {
      foundCategory = cleanCategory(foundCategory)
      if (foundCategory) {
        console.log(`│  ✅ [STRATEGY-6] SUCCESS: "${foundCategory}"`)
        await browser.close()
        const duration = Date.now() - startTime
        console.log(`│\n└─ EXTRACTION COMPLETE (${duration}ms)\n`)
        return res.json({
          category: foundCategory,
          method: 'deep_text_scan',
          confidence: 'medium',
          extractionTime: duration,
        })
      }
    }
    console.log('│  ⚠️  [STRATEGY-6] No category via text scan')
    console.log('│')

    // STRATEGY 7: Check for specific Google Maps classes
    console.log('│  🔍 [STRATEGY-7] Checking known Google Maps CSS classes...')
    foundCategory = await page.evaluate(() => {
      // Known class patterns (these change, but worth trying)
      const knownClasses = [
        '.DkEaL',
        '.fontBodyMedium',
        '[data-item-id="authority"]',
        'div[class*="category"]',
        'span[class*="category"]',
      ]

      for (const cls of knownClasses) {
        const elements = document.querySelectorAll(cls)
        console.log(
          `     [EVAL] Checking class "${cls}": ${elements.length} found`,
        )

        for (const el of elements) {
          const text = el.textContent?.trim()
          if (text && text.length > 3 && text.length < 80) {
            const rect = el.getBoundingClientRect()
            if (rect.top > 0 && rect.top < 600) {
              console.log(`     [EVAL] Found: "${text}"`)
              return text
            }
          }
        }
      }
      return null
    })

    if (foundCategory) {
      foundCategory = cleanCategory(foundCategory)
      if (foundCategory) {
        console.log(`│  ✅ [STRATEGY-7] SUCCESS: "${foundCategory}"`)
        await browser.close()
        const duration = Date.now() - startTime
        console.log(`│\n└─ EXTRACTION COMPLETE (${duration}ms)\n`)
        return res.json({
          category: foundCategory,
          method: 'css_classes',
          confidence: 'medium',
          extractionTime: duration,
        })
      }
    }
    console.log('│  ⚠️  [STRATEGY-7] No category via CSS classes')
    console.log('│')

    // STRATEGY 8: Use intercepted network data
    console.log('│  🔍 [STRATEGY-8] Checking intercepted network data...')
    if (interceptedCategories.length > 0) {
      foundCategory = interceptedCategories[0]
      console.log(`│  ✅ [STRATEGY-8] SUCCESS: "${foundCategory}"`)
      console.log(
        `│  📊 [INFO] Total intercepted: ${interceptedCategories.length}`,
      )
      interceptedCategories.forEach((cat, i) => {
        console.log(`│      ${i + 1}. "${cat}"`)
      })

      await browser.close()
      const duration = Date.now() - startTime
      console.log(`│\n└─ EXTRACTION COMPLETE (${duration}ms)\n`)
      return res.json({
        category: foundCategory,
        method: 'network_interception',
        confidence: 'high',
        allCategoriesFound: interceptedCategories,
        extractionTime: duration,
      })
    }
    console.log('│  ⚠️  [STRATEGY-8] No categories intercepted')
    console.log('│')
    console.log('└─ PHASE 4 COMPLETE - ALL STRATEGIES EXHAUSTED\n')

    // ========================================================================
    // PHASE 5: DEBUG OUTPUT
    // ========================================================================
    console.log('┌─ PHASE 5: GENERATING DEBUG OUTPUT')
    console.log('│')

    const timestamp = Date.now()
    const screenshotPath = `debug-screenshot-${timestamp}.png`
    const htmlPath = `debug-html-${timestamp}.html`

    console.log('│  📸 [DEBUG] Capturing screenshot...')
    await page.screenshot({
      path: screenshotPath,
      fullPage: true,
    })
    console.log(`│  ✅ [DEBUG] Screenshot saved: ${screenshotPath}`)

    console.log('│  📄 [DEBUG] Saving HTML content...')
    const htmlContent = await page.content()
    require('fs').writeFileSync(htmlPath, htmlContent)
    console.log(`│  ✅ [DEBUG] HTML saved: ${htmlPath}`)

    console.log('│  📊 [DEBUG] Extracting page info...')
    const pageInfo = await page.evaluate(() => {
      return {
        title: document.title,
        url: window.location.href,
        metaDescription: document.querySelector('meta[name="description"]')
          ?.content,
        bodyText: document.body.innerText.substring(0, 500),
        scriptCount: document.querySelectorAll('script').length,
        buttonCount: document.querySelectorAll('button').length,
      }
    })
    console.log('│  📋 [DEBUG] Page info:', JSON.stringify(pageInfo, null, 2))

    console.log('└─ PHASE 5 COMPLETE\n')

    await browser.close()

    const duration = Date.now() - startTime

    console.log('═'.repeat(80))
    console.log('❌ [RESULT] CATEGORY NOT FOUND')
    console.log('═'.repeat(80))
    console.log(`⏱️  [TIME] Total execution: ${duration}ms`)
    console.log(`📊 [STATS] Strategies tried: 8`)
    console.log(`📁 [DEBUG] Files generated:`)
    console.log(`   - ${screenshotPath}`)
    console.log(`   - ${htmlPath}`)
    console.log('═'.repeat(80) + '\n')

    res.status(404).json({
      error: 'Category not found',
      message:
        'All 8 extraction strategies failed. Google may have updated their page structure.',
      strategiesTried: [
        'DOM button extraction',
        'Page title parsing',
        'Meta tag extraction',
        'JSON-LD structured data',
        'ARIA label scanning',
        'Deep text node traversal',
        'CSS class targeting',
        'Network request interception',
      ],
      debugFiles: {
        screenshot: screenshotPath,
        html: htmlPath,
      },
      pageInfo: pageInfo,
      executionTime: duration,
      suggestion:
        'Please check the debug files and provide them for further analysis.',
    })
  } catch (error) {
    console.error('\n' + '═'.repeat(80))
    console.error('💥 [FATAL ERROR] EXCEPTION OCCURRED')
    console.error('═'.repeat(80))
    console.error('📋 [ERROR]', error.message)
    console.error('📚 [STACK]', error.stack)
    console.error('═'.repeat(80) + '\n')

    if (browser) {
      await browser.close()
    }

    const duration = Date.now() - startTime

    res.status(500).json({
      error: 'Scraping failed',
      message: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined,
      executionTime: duration,
    })
  }
})

// ============================================================================
// SERVER STARTUP
// ============================================================================

app.listen(PORT, () => {
  console.log('\n' + '═'.repeat(80))
  console.log('🚀 BULLETPROOF GOOGLE MAPS SCRAPER v3.0')
  console.log('═'.repeat(80))
  console.log('🌐 Server Status: ONLINE')
  console.log(`📡 Port: ${PORT}`)
  console.log(`📍 Endpoint: POST http://localhost:${PORT}/scrape`)
  console.log('📋 Request Body: { "url": "https://maps.google.com/..." }')
  console.log('')
  console.log('✨ Features Enabled:')
  console.log('   ✓ Stealth Mode (puppeteer-extra-plugin-stealth)')
  console.log('   ✓ Network Request Interception')
  console.log('   ✓ 8 Extraction Strategies')
  console.log('   ✓ Comprehensive Logging')
  console.log('   ✓ Debug File Generation')
  console.log('   ✓ SPA Support (Google Maps)')
  console.log('')
  console.log('📊 Extraction Strategies:')
  console.log('   1. DOM Button Extraction')
  console.log('   2. Page Title Parsing')
  console.log('   3. Meta Tag Extraction')
  console.log('   4. JSON-LD Structured Data')
  console.log('   5. ARIA Label Scanning')
  console.log('   6. Deep Text Node Traversal')
  console.log('   7. CSS Class Targeting')
  console.log('   8. Network Interception (API responses)')
  console.log('═'.repeat(80))
  console.log('✅ Ready to accept scraping requests!')
  console.log('═'.repeat(80) + '\n')
})

process.on('SIGTERM', () => {
  console.log('\n👋 SIGTERM received - shutting down gracefully...')
  process.exit(0)
})

process.on('SIGINT', () => {
  phase
  console.log('\n👋 SIGINT received - shutting down gracefully...')
  process.exit(0)
})
