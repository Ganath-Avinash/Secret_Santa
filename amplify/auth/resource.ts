import { defineAuth } from '@aws-amplify/backend';

/**
 * Cognito user pool: email and password only (D-8). Self sign-up is on, new users must verify their email with a code.
 * The user's name is a required attribute, so the ID token carries `name` and `email` claims for the API.
 */
export const auth = defineAuth({
  loginWith: {
    email: {
      verificationEmailStyle: 'CODE',
      verificationEmailSubject: 'Your Secret Santa, Sorted verification code',
      verificationEmailBody: (createCode) => `Your verification code is ${createCode()}. It expires in 24 hours.`,
    },
  },
  userAttributes: {
    fullname: { required: true, mutable: true },
  },
  accountRecovery: 'EMAIL_ONLY',
});
