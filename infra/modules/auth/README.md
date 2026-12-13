# auth (to be built in a later phase)

Cognito user pool (Essentials tier, no paid add-ons): email sign-up and verification, passkeys, optional TOTP MFA, password policy, refresh-token rotation, 15-minute access tokens. A confidential app client (secret in Secrets Manager, read only by the auth Lambda), callback/logout URLs on the CloudFront address, default `*.auth.eu-west-1.amazoncognito.com` domain. Phase 3.
