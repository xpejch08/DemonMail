import React from 'react';
import { Contact, Utils } from 'mailspring-exports';

// Initials on a colour derived from the address. Deliberately offline: the
// shared ContactProfilePhoto also requests a Gravatar for every contact,
// which would send a hash of each sender's address out on every message.
export default function SenderAvatar({ contact }: { contact?: Contact }) {
  if (!contact) {
    return <div className="sender-avatar" />;
  }
  const hue = Utils.hueForString(contact.email);
  return (
    <div
      className="sender-avatar"
      style={{ background: `hsl(${hue}, 45%, 38%)` }}
      aria-hidden="true"
      title={contact.email}
    >
      {contact.nameAbbreviation()}
    </div>
  );
}
