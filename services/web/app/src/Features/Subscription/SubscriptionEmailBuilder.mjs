import _ from 'lodash'
import EmailBuilder from '../Email/EmailBuilder.mjs'
import EmailMessageHelper from '../Email/EmailMessageHelper.mjs'
import settings from '@overleaf/settings'

function _list(items, isPlainText) {
  if (isPlainText) {
    return items.map((item) => `- ${item}`).join('\r\n')
  }
  return `<ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul>`
}

EmailBuilder.templates.trialOnboarding = EmailBuilder.NoCTAEmailTemplate({
  subject(opts) {
    return `Welcome to your ${settings.appName} ${_.escape(opts.planName)} plan trial`
  },
  title(opts) {
    return `Welcome to your ${settings.appName} ${_.escape(opts.planName)} plan trial`
  },
  greeting() {
    return 'Hello,'
  },
  message(opts, isPlainText) {
    const helpUrl = `${settings.siteUrl}/learn`
    const readMore = () =>
      EmailMessageHelper.displayLink('Read More', helpUrl, isPlainText)
    const cancel = EmailMessageHelper.displayLink(
      'cancel at any time',
      helpUrl,
      isPlainText
    )
    const unsubscribe = EmailMessageHelper.displayLink(
      'here',
      `${settings.siteUrl}/user/email-preferences`,
      isPlainText
    )

    const canInviteMoreNamedCollaborators =
      opts.features.collaborators === -1 ||
      opts.features.collaborators > settings.defaultFeatures.collaborators

    let n = 1
    return [
      `Welcome to your ${settings.appName} Premium Features Trial! We really appreciate your support of ${settings.appName} and are excited for you to use our premium features and get the most out of your trial.`,
      `<b>During your trial period, be sure to check out these premium features:</b>`,

      ...(canInviteMoreNamedCollaborators
        ? [
            `${n++}. <b>Invite more collaborators</b>: You can now invite named collaborators to your project via the ‘share’ menu in your project (with read-only or edit access). Simply add their email address and an email invitation will be sent to them. You can remove these named collaborators at any time via the same ‘share’ menu.`,
            _list([`Inviting Named Collaborators: ${readMore()}`], isPlainText),
          ]
        : []),

      `${n++}. <b>Increased compile timeout</b>: You now have more time for compilation (to generate a PDF of your document) before receiving a timeout error message.`,
      _list([`Compile Timeout: ${readMore()}`], isPlainText),

      ...(opts.features.trackChanges
        ? [
            `${n++}. <b>Real-time track changes</b>: The track changes mode lets you see exactly what has been changed by your collaborators, and allows you to accept or reject each individual change.`,
            _list([`Track Changes: ${readMore()}`], isPlainText),
          ]
        : []),

      `${n++}. <b>Full document history and versioning</b>: View the entire history of your project with the ability to revert to previous versions of your document from your project history (versus only 24 hours of history availability on a free ${settings.appName} account). No more fear of losing work or making changes you can’t undo.`,
      _list(
        [`History: ${readMore()}`, `Versioning: ${readMore()}`],
        isPlainText
      ),

      `${n++}. <b>Advanced reference search</b>: You can search by citation key, and our premium feature allows the added ability to search by author, title, year, or journal.`,
      _list([`Advanced Reference Search: ${readMore()}`], isPlainText),

      `${n++}. <b>Reference manager sync</b>: You can link your Mendeley and Zotero accounts to your ${settings.appName} account, allowing you to import your reference library and keep your ${settings.appName} document in sync with the references stored in Mendeley / Zotero.`,
      _list([`Reference Manager Sync: ${readMore()}`], isPlainText),

      `${n++}. <b>Dropbox Sync</b>: You can link your Dropbox account to your ${settings.appName} account, allowing 2-way integration with Dropbox.`,
      _list([`Dropbox Sync: ${readMore()}`], isPlainText),

      `${n++}. <b>Git and GitHub integration</b>: You can configure your ${settings.appName} project to sync directly with a repository on GitHub, or you can use raw git access. This allows you to work offline and sync your files whenever you come back online. You can also use our ${settings.appName} Git Bridge integration, which lets you git clone, push and pull changes between the online ${settings.appName} editor, and your local offline git repository.`,
      _list([`Git, GitHub and Git Bridge: ${readMore()}`], isPlainText),

      `${n++}. <b>Symbol Palette</b>: A quick and convenient tool to insert math symbols into your document.`,
      _list([`Symbol Palette: ${readMore()}`], isPlainText),

      `${n++}. <b>Online tutorials and knowledge base</b>: We have an extensive online knowledge base providing a wide range of platform guidance, LaTeX tutorials, and technical articles.`,
      _list(
        [
          `LaTeX tutorials: ${readMore()}`,
          `Knowledge base: ${readMore()}`,
          `Technical articles: ${readMore()}`,
        ],
        isPlainText
      ),

      `Your trial will last for seven days from when you started it, and you can ${cancel} via your subscription page on your dashboard. If you’d like to continue your subscription after your trial, you’re all set!`,

      `Thanks again for supporting ${settings.appName} - Happy TeXing!`,
      isPlainText
        ? `The ${settings.appName} Team`
        : `The ${settings.appName} Team <hr>`,

      `You're receiving this email because you've recently signed up for an ${settings.appName} premium trial. If you've previously subscribed to emails about product offers and company news and events, you can unsubscribe ${unsubscribe}.`,
    ].map((m) => (isPlainText ? EmailMessageHelper.cleanHTML(m, true) : m))
  },
})
