# Purpose Notice and Consent Form

**Date:** {{date}}

## 01 Who is asking, and who is being asked

This notice is given under the Digital Personal Data Protection Act, 2023. {{business.name}} is the Data Fiduciary. The person named below is the Data Principal.

**Data Fiduciary (Consent Requester):** {{business.name}} · {{business.contactLine}} · {{business.addressLine}}

{{#each identifiers}}
{{type}}: {{value}}
{{/each}}

**Data Principal (Consent Provider):** {{customer.name}} · {{customer.contactLine}}

## 02 What is being asked for, and why

{{business.name}} asks for the documents below for this purpose only: **{{purpose}}**. Each document is used for the purpose written against it and for nothing else.

| Document requested | Purpose |
| --- | --- |
{{#each documents}}
| {{name}} | {{purpose}} |
{{/each}}

{{#if aadhaar}}
Sharing Aadhaar is voluntary. A masked Aadhaar, which shows only the last four digits, is accepted for this purpose, and you may give another identity document instead.
{{/if}}

## 03 How long, and what happens after

**Consent period:** This consent is valid for {{durationDays}} days, until {{expiry}}, or until the purpose above is complete, whichever comes first.

**After the period:** {{business.name}} deletes its copies of these documents, unless a law requires it to keep them, in which case it will tell you which law and for how long.

## 04 Your rights

**Withdrawal:** You can withdraw this consent at any time by contacting the grievance officer below. Withdrawing is as easy as giving: one message is enough. After withdrawal, {{business.name}} stops using the documents, except where a law requires otherwise.

**Your rights:** You can also ask what personal data {{business.name}} holds about you, ask for it to be corrected or erased, and nominate a person to exercise these rights for you.

## 05 Questions and complaints

**Grievance officer:** {{officer.name}} · {{officer.contactLine}} · {{officer.addressLine}}

**Complaints:** {{business.name}} replies within 30 days. If you are not satisfied with the reply, you can complain to the Data Protection Board of India.

## 06 Consent

By signing below, the Data Principal gives free, specific, informed, unconditional and unambiguous consent to {{business.name}} to collect and use the documents listed above, solely for the purposes stated and for the period stated.

::: signatures
role: Data Principal (Consent Provider) | name: {{customer.name}}
role: Data Fiduciary (Consent Requester) | name: {{business.name}}
:::
