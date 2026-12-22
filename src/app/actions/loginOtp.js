'use server';

import { getAdminClient } from '@/utils/supabase/adminClient';
import { sendAdminAccountEmailOtp } from '@/lib/adminEmailOtpInternal';
import {
  checkOtpProgressiveCooldown,
  formatOtpWaitDuration,
  recordOtpAuditEvent,
  resolveOtpClientIp,
} from '@/lib/otpCooldown';

// Supabase owns OTP storage, expiry and verification across server instances.
// Never return email_otp, hashed_token or action_link to the unauthenticated client.
export async function requestEmailLoginOtp(email) {
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 254) {
    return { success: false, error: 'Please provide a valid official email address.' };
  }

  try {
    const adminClient = getAdminClient();
    const clientIp = await resolveOtpClientIp();

    const cooldown = await checkOtpProgressiveCooldown(adminClient, {
      action: 'Login OTP Request',
      email: cleanEmail,
      clientIp,
      enforceIpLadder: false,
      ipBurstGuard: {
        blockedAction: 'Login OTP Blocked',
        maxBlockedPer15m: 8,
        maxValidPer15m: 25,
      },
    });
    if (!cooldown.allowed) {
      await recordOtpAuditEvent(adminClient, {
        action: 'Login OTP Blocked',
        email: cleanEmail,
        clientIp,
        empName: 'Login Rate Guard',
        target: `Login OTP rate limited (${cooldown.reason}, attempt #${cooldown.attemptCount}, wait ${cooldown.retryAfterSec}s)`,
        recordInLadder: false,
      });
      return {
        success: false,
        retryAfterSeconds: cooldown.retryAfterSec,
        error: `Too many OTP requests. Please wait ${formatOtpWaitDuration(cooldown.retryAfterSec)} before requesting another code.`,
      };
    }

    // Quote PostgREST filter values and escape ILIKE wildcards for exact email matching.
    const emailPattern = cleanEmail.replace(/[\\%_]/g, character => `\\${character}`);
    const emailFilter = JSON.stringify(emailPattern);
    const { data: user, error } = await adminClient
      .from('user_roles')
      .select('user_id,email,emp_official_mail_id,emp_name,role,is_approved')
      .or(`email.ilike.${emailFilter},emp_official_mail_id.ilike.${emailFilter}`)
      .maybeSingle();

    const exactEmailMatch = [user?.email, user?.emp_official_mail_id]
      .some(address => typeof address === 'string' && address.trim().toLowerCase() === cleanEmail);
    if (error || !user?.user_id || !exactEmailMatch) {
      await recordOtpAuditEvent(adminClient, {
        action: 'Login OTP Blocked',
        email: cleanEmail,
        clientIp,
        empName: 'Login Probe Guard',
        target: 'Login OTP requested for unregistered email',
        recordInLadder: false,
      });
      return { success: false, error: 'No workplace account found with this email. Please contact your administrator.' };
    }
    if (user.is_approved === false && !['admin', 'Admin'].includes(user.role)) {
      return { success: false, error: 'Your account is pending administrator approval before you can sign in.' };
    }

    // Use the existing Auth user's canonical address, including when an employee
    // signs in with their official-email alias. Do not create accounts via magiclink.
    const { data: authData, error: authError } = await adminClient.auth.admin.getUserById(user.user_id);
    const verificationEmail = authData?.user?.email;
    if (authError || authData?.user?.id !== user.user_id || !verificationEmail) {
      return { success: false, error: 'Your login account could not be found. Please contact your administrator.' };
    }

    const { data: linkData, error: linkError } = await adminClient.auth.admin.generateLink({
      type: 'magiclink',
      email: verificationEmail,
    });
    const otp = linkData?.properties?.email_otp;
    if (linkError || linkData?.user?.id !== user.user_id || !/^\d{6,10}$/.test(otp || '')) {
      return { success: false, error: 'Authentication service temporarily unavailable. Please sign in with password.' };
    }

    const sent = await sendAdminAccountEmailOtp(cleanEmail, otp, 'login_otp', {
      name: user.emp_name || 'User',
      email: cleanEmail,
      company: 'SPC Workplace',
    });
    if (!sent?.success) {
      return { success: false, error: 'Could not send the login email. Please try again shortly or sign in with password.' };
    }

    await recordOtpAuditEvent(adminClient, {
      action: 'Login OTP Request',
      email: cleanEmail,
      clientIp,
      empName: user.emp_name || cleanEmail,
      target: `Email login OTP sent (attempt #${cooldown.attemptCount + 1})`,
      recordInLadder: true,
      recordIpMirror: false,
    });

    return {
      success: true,
      verificationEmail,
      otpLength: otp.length,
      nextCooldownSeconds: cooldown.nextCooldownSeconds,
      message: `A ${otp.length}-digit login code has been sent to ${cleanEmail}. Use the latest email code.`,
    };
  } catch {
    return { success: false, error: 'Could not request a login code. Please try again shortly or sign in with password.' };
  }
}
