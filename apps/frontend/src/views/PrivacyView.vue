<script setup>
import { site } from "../config.js";
import LegalLayout from "../components/LegalLayout.vue";
</script>

<template>
  <LegalLayout title="Privacy policy">
    <p>
      This policy explains what information {{ site.name }} collects when you use it,
      why, and what you can do about it. {{ site.name }} is operated by
      {{ site.operator }}.
    </p>

    <h2>What we collect</h2>
    <ul>
      <li>
        <strong>Your Google account details.</strong> You sign in with Google. Google tells us
        your email address, your name and an account ID. We use the name only to suggest a
        display name. We never see your Google password and get no access to anything else
        in your Google account.
      </li>
      <li><strong>Your display name.</strong> The name you choose, shown to other people.</li>
      <li>
        <strong>Boxes you belong to.</strong> Which boxes you created or joined, your role in
        each (owner, admin or member), and whether you muted it.
      </li>
      <li>
        <strong>Messages.</strong> The text of every message you send, where you sent it (a
        channel or a private chat), the time, and the display name you had at the time.
      </li>
      <li>
        <strong>Read positions.</strong> The last message you have seen in each channel and
        private chat, so we can show unread counts.
      </li>
      <li>
        <strong>Invites.</strong> Who made each invite link, when, its limits and how many times
        it was used. For invites sent in a private chat: who invited whom, to which box, and
        whether it was accepted or declined.
      </li>
      <li>
        <strong>Online status.</strong> Whether you currently have the app open. This is not
        stored once you disconnect.
      </li>
      <li>
        <strong>Server logs.</strong> Technical information about each request, such as your
        IP address, browser type, the page requested and the time.
      </li>
    </ul>

    <h2>Cookies and browser storage</h2>
    <p>
      {{ site.name }} sets one cookie, which keeps you signed in. It holds a random code and
      nothing else, cannot be read by scripts on the page, and lasts 30 days or until you sign
      out. The site does not work without it.
    </p>
    <p>
      Your appearance (light or dark) and text size settings are saved in your browser's local
      storage and are never sent to our servers.
    </p>
    <p>
      {{ site.name }} does not use analytics, advertising or tracking tools. Fonts are served
      from our own server. The sign-in page loads Google's sign-in button from Google's
      servers, and Google handles that under
      <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">its own privacy policy</a>.
    </p>

    <h2>Who can see your information</h2>
    <ul>
      <li>
        <strong>Channel messages</strong> can be read by everyone who is a member of that box,
        including people who join later.
      </li>
      <li><strong>Private chat messages</strong> can be read only by the two people in the chat.</li>
      <li>
        <strong>Your display name</strong> is visible to members of boxes you are in, and anyone
        signed in can find it when starting a private chat.
      </li>
      <li><strong>Your email address</strong> is not shown to other people.</li>
      <li>
        <strong>Invite links:</strong> anyone who has a box's invite link can join that box
        until the link expires, runs out of uses or is replaced.
      </li>
    </ul>
    <p>
      Messages are stored on our servers without end-to-end encryption. The operator can
      access them when needed to run the service, investigate abuse or meet a legal duty.
    </p>

    <h2>Why we use this information</h2>
    <ul>
      <li>To create your account and sign you in.</li>
      <li>To deliver messages, show unread counts and show who is online.</li>
      <li>To run boxes, channels, invite links and private chats.</li>
      <li>To keep the service running, find faults and prevent abuse.</li>
    </ul>
    <p>We do not sell your information or use it for advertising. We do not send you email.</p>

    <h2>How long we keep it</h2>
    <p>
      Your account is kept until you ask us to delete it. Messages are kept
      {{ site.messageRetention }}. When a box is deleted, its channels and messages are
      deleted with it. Used or replaced invite links are removed after 30 days. Server logs
      are kept only as long as needed to run and secure the service.
    </p>

    <h2>Where it is stored</h2>
    <p>
      Information is stored on servers controlled by the operator. If a hosting provider is
      used, it processes the data only to run the service on our behalf.
    </p>

    <h2>Your choices and rights</h2>
    <p>
      You can change your display name, mute boxes and leave boxes at any time in the app. To
      delete your account or your messages, or to ask what information we hold about you,
      write to {{ site.contactEmail }} from the email address of your Google account.
      Depending on where you live, you may have further rights under data protection law,
      including the right to correct your data.
    </p>

    <h2>Children</h2>
    <p>{{ site.name }} is not intended for children under 13.</p>

    <h2>Changes to this policy</h2>
    <p>If this policy changes, the date at the top of this page will be updated.</p>

    <h2>Contact</h2>
    <p>Questions about this policy: {{ site.contactEmail }}.</p>
  </LegalLayout>
</template>
