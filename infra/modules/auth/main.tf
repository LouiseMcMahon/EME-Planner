# Sign-in with Amazon Cognito (Essentials tier: no paid add-ons). Email + password, passkeys, optional authenticator-app MFA.
# The planner never sees a password: the browser goes to Cognito's managed login and the auth Lambda (a confidential client) swaps the code for tokens.
terraform {
  required_providers {
    aws    = { source = "hashicorp/aws" }
    random = { source = "hashicorp/random" }
  }
}

resource "aws_cognito_user_pool" "this" {
  name                     = "${var.name_prefix}-users"
  user_pool_tier           = "ESSENTIALS"
  deletion_protection      = var.deletion_protection ? "ACTIVE" : "INACTIVE"
  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]
  mfa_configuration        = "OPTIONAL"

  software_token_mfa_configuration {
    enabled = true
  }

  password_policy {
    minimum_length                   = 8
    require_lowercase                = true
    require_uppercase                = true
    require_numbers                  = true
    require_symbols                  = false
    temporary_password_validity_days = 3
  }

  sign_in_policy {
    allowed_first_auth_factors = ["PASSWORD", "WEB_AUTHN"]
  }

  web_authn_configuration {
    user_verification = "preferred"
  }

  account_recovery_setting {
    recovery_mechanism {
      name     = "verified_email"
      priority = 1
    }
  }

  admin_create_user_config {
    allow_admin_create_user_only = false
  }

  # Our own sender when there is a verified SES identity, otherwise Cognito's default.
  email_configuration {
    email_sending_account = var.ses_identity_arn == "" ? "COGNITO_DEFAULT" : "DEVELOPER"
    source_arn            = var.ses_identity_arn == "" ? null : var.ses_identity_arn
    from_email_address    = var.ses_identity_arn == "" ? null : var.from_email
  }

  # The emails say plainly that they are from EME Planner and what to do with the code.
  verification_message_template {
    default_email_option = "CONFIRM_WITH_CODE"
    email_subject        = "EME Planner: your verification code"
    email_message        = "Your EME Planner verification code is {####}\n\nEnter it on the sign-up page to finish creating your account. If you did not ask for this, ignore this email and nothing will happen.\n\nEME Planner: Moon windows for your station."
  }

  lifecycle {
    prevent_destroy = false
  }
}

resource "random_id" "domain" {
  byte_length = 4
}

resource "aws_cognito_user_pool_domain" "this" {
  domain                = "${var.name_prefix}-${random_id.domain.hex}"
  user_pool_id          = aws_cognito_user_pool.this.id
  managed_login_version = 2
}

resource "aws_cognito_user_pool_client" "this" {
  name            = "${var.name_prefix}-web"
  user_pool_id    = aws_cognito_user_pool.this.id
  generate_secret = true

  allowed_oauth_flows_user_pool_client = true
  allowed_oauth_flows                  = ["code"]
  allowed_oauth_scopes                 = ["openid", "email"]
  supported_identity_providers         = ["COGNITO"]
  callback_urls                        = ["${var.app_origin}/auth/callback"]
  logout_urls                          = ["${var.app_origin}/"]

  explicit_auth_flows           = ["ALLOW_USER_AUTH"] # with refresh-token rotation on, Cognito refuses ALLOW_REFRESH_TOKEN_AUTH here; the refresh grant still works
  prevent_user_existence_errors = "ENABLED"
  enable_token_revocation       = true

  access_token_validity  = 15
  id_token_validity      = 15
  refresh_token_validity = 30
  token_validity_units {
    access_token  = "minutes"
    id_token      = "minutes"
    refresh_token = "days"
  }

  refresh_token_rotation {
    feature                    = "ENABLED"
    retry_grace_period_seconds = 10
  }
}

# The sign-in pages in the app's own look (dark, the same colours and logo), so they do not feel like a different site. The settings were made from
# Cognito's own defaults with the app's palette (style.css) applied; the logo and favicon are in branding/.
resource "aws_cognito_managed_login_branding" "this" {
  client_id    = aws_cognito_user_pool_client.this.id
  user_pool_id = aws_cognito_user_pool.this.id
  settings     = file("${path.module}/branding/settings.json")

  dynamic "asset" {
    for_each = ["DARK", "LIGHT"]
    content {
      category   = "PAGE_HEADER_LOGO"
      color_mode = asset.value
      extension  = "SVG"
      bytes      = filebase64("${path.module}/branding/logo.svg")
    }
  }

  dynamic "asset" {
    for_each = ["DARK", "LIGHT"]
    content {
      category   = "FAVICON_ICO"
      color_mode = asset.value
      extension  = "ICO"
      bytes      = filebase64("${path.module}/branding/favicon.ico")
    }
  }
}

# The auth Lambda's own secret: the client secret, and the key that encrypts the refresh-token cookie (32 random bytes).
resource "random_bytes" "cookie_key" {
  length = 32
}

resource "aws_secretsmanager_secret" "auth" {
  name                    = "${var.name_prefix}/auth"
  kms_key_id              = var.kms_key_arn
  recovery_window_in_days = var.deletion_protection ? 30 : 0
}

resource "aws_secretsmanager_secret_version" "auth" {
  secret_id = aws_secretsmanager_secret.auth.id
  secret_string = jsonencode({
    clientSecret = aws_cognito_user_pool_client.this.client_secret
    cookieKey    = random_bytes.cookie_key.base64
  })
}
