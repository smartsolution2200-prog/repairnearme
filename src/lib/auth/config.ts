/**
 * Authentication settings shared by the forms (client) and the Server
 * Actions (server). Keep PASSWORD_MIN_LENGTH equal to (or above) the
 * "Minimum password length" set in Supabase: Authentication > Providers >
 * Email. Supabase enforces its own setting too.
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72; // bcrypt limit used by Supabase Auth
export const NAME_MAX_LENGTH = 200; // matches profiles.full_name check
export const EMAIL_MAX_LENGTH = 254;
