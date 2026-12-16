<script setup>
import { site } from "../config.js";
import LegalLayout from "../components/LegalLayout.vue";
</script>

<template>
  <LegalLayout title="Terms and conditions">
    <p>
      These terms apply when you use {{ site.name }}, a chat service operated by
      {{ site.operator }}. By signing in you agree to them. If you do not agree, do not use
      the service.
    </p>

    <h2>Your account</h2>
    <p>
      You sign in with your Google account. Keep that account secure: anyone who can sign in
      to it can use {{ site.name }} as you. You are responsible for what happens under your
      account.
    </p>

    <h2>Boxes, channels and invite links</h2>
    <p>
      Anyone can create a box and becomes its owner. Owners and admins can change the box,
      manage its channels, make invite links and remove members. Owners of a box are
      responsible for who they invite and for keeping their box within these terms.
    </p>
    <p>
      Anyone with a box's invite link can join it. Share links only with people you want in
      the box, and make a new link if one is shared too widely.
    </p>

    <h2>Private chats</h2>
    <p>
      You can start a private chat with anyone signed in to {{ site.name }}. Do not use
      private chats to send messages people have not asked for, such as spam or harassment.
    </p>

    <h2>What you may not do</h2>
    <ul>
      <li>Post anything illegal, or anything that harasses, threatens or abuses others.</li>
      <li>Pretend to be another person or organisation, including through your display name or a box name.</li>
      <li>Post other people's personal information without their permission.</li>
      <li>Post spam, malware or links intended to deceive.</li>
      <li>Try to disrupt the service, overload it or access it in ways it was not designed for.</li>
    </ul>

    <h2>Your messages</h2>
    <p>
      You are responsible for what you post. You keep any rights you have in your messages.
      By posting, you allow us to store them and show them to the people who can see that
      channel or private chat, which is needed for the service to work.
    </p>

    <h2>Moderation</h2>
    <p>
      Box owners and admins can remove members from their box. We may also remove messages
      or boxes, change a display name, or suspend or delete an account, without notice, if we
      believe these terms have been broken or the service is at risk.
    </p>

    <h2>Availability</h2>
    <p>
      The service is provided as it is. We do not promise that it will always be available or
      free of errors, and messages may be lost. We may change or stop the service at any time.
    </p>

    <h2>Liability</h2>
    <p>
      To the extent the law allows, {{ site.operator }} is not liable for any loss or damage
      arising from your use of the service or from content posted by other users. Nothing in
      these terms limits liability that cannot be limited by law.
    </p>

    <h2>Closing your account</h2>
    <p>
      You can stop using {{ site.name }} at any time. To delete your account, write to
      {{ site.contactEmail }} from the email address of your Google account.
    </p>

    <h2>Privacy</h2>
    <p>
      How we handle your information is described in the
      <RouterLink to="/privacy">privacy policy</RouterLink>.
    </p>

    <h2>Changes to these terms</h2>
    <p>
      If these terms change, the date at the top of this page will be updated. Continuing to
      use the service after a change means you accept the new terms.
    </p>

    <h2>Governing law</h2>
    <p>These terms are governed by the laws of {{ site.jurisdiction }}.</p>

    <h2>Contact</h2>
    <p>Questions about these terms: {{ site.contactEmail }}.</p>
  </LegalLayout>
</template>
