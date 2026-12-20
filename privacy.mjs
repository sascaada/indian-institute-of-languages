// Public website privacy notice. The office contact details come from the current site record.
export function privacyPolicy(site,esc){
  const email=String(site.email||'').trim();
  const phone=String(site.phone||'').trim();
  const address=(Array.isArray(site.address)?site.address:[site.address]).filter(Boolean).map(esc).join('<br>');
  const contacts=[
    email?'<a href="mailto:'+esc(email)+'">'+esc(email)+'</a>':'',
    phone?'<a href="tel:'+esc(phone.replace(/[^+0-9]/g,''))+'">'+esc(phone)+'</a>':'',
    address
  ].filter(Boolean).join('<br>');
  const name=esc(site.name);
  return `<main id="main" class="syllabus-page privacy-page">
    <a class="text-link" href="/">Back to home</a>
    <h1>Privacy Policy</h1>
    <p class="privacy-updated">Last updated 20 December 2026</p>
    <p>This notice explains what ${name} (IIL) does with personal information when you browse our website, enquire about a language course or contact the institute online.</p>
    <section><h2>Who is responsible for your information?</h2>
      <p>${name} manages the website and its student enquiries. You can contact the institute using the details at the end of this notice for questions about your information.</p>
    </section>
    <section><h2>Information we receive</h2>
      <ul>
        <li><strong>Demo requests.</strong> Your name, phone or WhatsApp number, chosen course and preferred class time. Submitting the form creates an enquiry reference, records the time of submission and stores the request for our office.</li>
        <li><strong>Messages.</strong> If you call, email or contact us on WhatsApp or social media, we receive the information you choose to share in that conversation.</li>
        <li><strong>Website and security information.</strong> Our hosting provider may process technical information such as IP addresses, browser details and requests to deliver and protect the site. Staff sign-in attempts and administrative actions are also recorded for security.</li>
      </ul>
      <p>The demo form does not require payment details, government identification or a date of birth. Please avoid submitting sensitive documents through it.</p>
    </section>
    <section><h2>How we use your information</h2>
      <p>We use your enquiry to answer your questions, recommend a course, arrange a free demonstration class and contact you about that request. We also use relevant information to keep the website working securely, manage office records and meet applicable legal requirements. The website does not use demo requests to build an advertising profile.</p>
      <p>Providing information through the demo form is voluntary. If you choose to submit it, you agree that the institute may handle your details for the requested follow-up. You can ask us to stop contacting you at any time.</p>
    </section>
    <section><h2>WhatsApp and other service providers</h2>
      <p>Enquiries submitted through the website are stored in the institute’s Cloudflare-hosted database and made available to authorised office staff. Cloudflare supports the website’s delivery, storage and security.</p>
      <p>When a WhatsApp handoff is available, the site prepares a message containing your name, course, preferred time and enquiry reference. WhatsApp handles the message under its own privacy terms. When you send the message, the institute can also receive your WhatsApp account details.</p>
      <p>Google Maps in the footer and Instagram videos may connect your browser to external services as their content loads. Links to social profiles, reviews and employers’ career pages lead to separate websites. Those providers may process technical information, use cookies or store messages according to their own policies. Their processing may take place outside India.</p>
      <p>Relevant information may also be disclosed when required by applicable law.</p>
      <ul class="privacy-links">
        <li><a href="https://www.cloudflare.com/privacypolicy/" target="_blank" rel="noopener noreferrer">Cloudflare privacy policy</a></li>
        <li><a href="https://www.whatsapp.com/legal/privacy-policy" target="_blank" rel="noopener noreferrer">WhatsApp privacy policy</a></li>
        <li><a href="https://privacycenter.instagram.com/policy/" target="_blank" rel="noopener noreferrer">Meta privacy policy</a></li>
        <li><a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">Google privacy policy</a></li>
      </ul>
    </section>
    <section><h2>Cookies and similar technologies</h2>
      <p>Public course pages do not use first-party advertising or analytics cookies. Essential sign-in cookies are used in the staff area for authentication and security. Embedded maps and social media may use their own cookies or similar storage. You can manage these through your browser settings. Blocking them may affect some features.</p>
    </section>
    <section><h2>Storage and security</h2>
      <p>Website enquiry records remain in the office database until removed by staff. There is currently no automatic deletion schedule for these records. You can ask the office to delete information that is no longer needed. Records may need to be retained where applicable law requires it, and external providers may have separate retention arrangements.</p>
      <p>The live website uses HTTPS and restricts access to office records through staff sign-in. No online service can guarantee complete security.</p>
    </section>
    <section><h2>Young learners and public content</h2>
      <p>If you are under 18, please ask a parent or legal guardian to submit an enquiry on your behalf. This site also displays classroom photographs, social media content and published reviews. If you have a privacy concern about a photograph or review on the site, contact the office.</p>
    </section>
    <section><h2>Your choices and requests</h2>
      <p>You may contact us to ask what information we hold about you, correct inaccurate information, request deletion, stop enquiry follow-ups, withdraw consent or raise a privacy concern, subject to applicable law. We may ask for information needed to confirm your identity before acting on a request. You can also contact the relevant authority about your rights under applicable Indian data protection law.</p>
    </section>
    <section><h2>Changes to this notice</h2>
      <p>We may revise this page when website features, data practices or legal requirements change. The update date above identifies the version of this notice.</p>
    </section>
    <section class="privacy-contact"><h2>Privacy enquiries</h2>
      <p>For questions or requests about personal information, contact ${name}.</p>
      <p>${contacts||'<a href="/#contact">Contact the institute</a>'}</p>
    </section>
  </main>`;
}
