import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../providers/customer_auth_provider.dart';

const Color _kPrimaryOrange = Color(0xFFF95620);
const Color _kTextDark = Color(0xFF1A1D26);
const Color _kTextMuted = Color(0xFF8E95A2);
const Color _kBorderLight = Color(0xFFECEEF2);

class ForgotPasswordSheet extends ConsumerStatefulWidget {
  final String initialEmail;
  final void Function(String email, String message)? onResetSuccess;

  const ForgotPasswordSheet({
    super.key,
    this.initialEmail = '',
    this.onResetSuccess,
  });

  @override
  ConsumerState<ForgotPasswordSheet> createState() => _ForgotPasswordSheetState();
}

class _ForgotPasswordSheetState extends ConsumerState<ForgotPasswordSheet> {
  late final TextEditingController _emailController;
  final TextEditingController _newPasswordController = TextEditingController();
  final TextEditingController _confirmPasswordController = TextEditingController();

  final List<TextEditingController> _otpControllers =
      List.generate(6, (_) => TextEditingController());
  final List<FocusNode> _otpFocusNodes = List.generate(6, (_) => FocusNode());

  int _step = 0; // 0 = enter email, 1 = enter OTP + new password
  bool _submitting = false;
  bool _obscureNew = true;
  bool _obscureConfirm = true;
  String? _errorText;
  String? _infoText;
  int _resendCooldown = 0;
  Timer? _cooldownTimer;

  @override
  void initState() {
    super.initState();
    _emailController = TextEditingController(text: widget.initialEmail.trim());
    for (int i = 1; i < 6; i++) {
      _otpFocusNodes[i].onKeyEvent = (node, event) {
        if (event is KeyDownEvent &&
            event.logicalKey == LogicalKeyboardKey.backspace &&
            _otpControllers[i].text.isEmpty) {
          _otpControllers[i - 1].clear();
          _otpFocusNodes[i - 1].requestFocus();
          return KeyEventResult.handled;
        }
        return KeyEventResult.ignored;
      };
    }
  }

  @override
  void dispose() {
    _cooldownTimer?.cancel();
    _emailController.dispose();
    _newPasswordController.dispose();
    _confirmPasswordController.dispose();
    for (final c in _otpControllers) {
      c.dispose();
    }
    for (final f in _otpFocusNodes) {
      f.dispose();
    }
    super.dispose();
  }

  void _startCooldown() {
    _cooldownTimer?.cancel();
    setState(() => _resendCooldown = 60);
    _cooldownTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) {
        timer.cancel();
        return;
      }
      if (_resendCooldown <= 1) {
        timer.cancel();
        setState(() => _resendCooldown = 0);
      } else {
        setState(() => _resendCooldown -= 1);
      }
    });
  }

  void _handleOtpChanged(int index, String rawValue) {
    final digits = rawValue.replaceAll(RegExp(r'\D'), '');
    if (digits.isEmpty) {
      _otpControllers[index].clear();
      if (index > 0) _otpFocusNodes[index - 1].requestFocus();
      return;
    }

    if (digits.length > 1) {
      final pasted = digits.length > 6 ? digits.substring(digits.length - 6) : digits;
      final startIdx = pasted.length >= 6 ? 0 : index;
      for (int offset = 0; offset < pasted.length && (startIdx + offset) < 6; offset++) {
        final targetIdx = startIdx + offset;
        _otpControllers[targetIdx].value = TextEditingValue(
          text: pasted[offset],
          selection: const TextSelection.collapsed(offset: 1),
        );
      }
      final nextIdx = (startIdx + pasted.length).clamp(0, 5);
      _otpFocusNodes[nextIdx].requestFocus();
      return;
    }

    _otpControllers[index].value = TextEditingValue(
      text: digits,
      selection: const TextSelection.collapsed(offset: 1),
    );
    if (index < 5) {
      _otpFocusNodes[index + 1].requestFocus();
    } else {
      _otpFocusNodes[index].unfocus();
    }
  }

  Future<void> _pasteOtpFromClipboard() async {
    final clip = await Clipboard.getData(Clipboard.kTextPlain);
    final digits = (clip?.text ?? '').replaceAll(RegExp(r'\D'), '');
    if (digits.length < 6) {
      setState(() => _errorText = 'មិនទាន់មានលេខកូដ ៦ ខ្ទង់ក្នុង Clipboard ទេ');
      return;
    }
    setState(() => _errorText = null);
    _handleOtpChanged(0, digits.substring(0, 6));
  }

  Future<void> _handleSendOtp() async {
    final email = _emailController.text.trim().toLowerCase();
    final emailRe = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');
    if (!emailRe.hasMatch(email)) {
      setState(() => _errorText = 'សូមបញ្ចូលអ៊ីមែលឱ្យបានត្រឹមត្រូវ');
      return;
    }

    setState(() {
      _submitting = true;
      _errorText = null;
      _infoText = null;
    });

    final result = await ref.read(customerAuthProvider.notifier).requestPasswordReset(email);
    if (!mounted) return;

    if (result.ok) {
      _startCooldown();
      setState(() {
        _submitting = false;
        _step = 1;
        _infoText = result.message;
      });
    } else {
      setState(() {
        _submitting = false;
        _errorText = result.message;
      });
    }
  }

  Future<void> _handleResetPassword() async {
    final email = _emailController.text.trim().toLowerCase();
    final code = _otpControllers.map((c) => c.text).join();
    final newPassword = _newPasswordController.text.trim();
    final confirmPassword = _confirmPasswordController.text.trim();

    if (!RegExp(r'^\d{6}$').hasMatch(code)) {
      setState(() => _errorText = 'សូមបញ្ចូលលេខកូដ OTP ៦ ខ្ទង់ឱ្យបានគ្រប់');
      return;
    }
    if (newPassword.length < 8 ||
        !RegExp(r'[A-Za-z]').hasMatch(newPassword) ||
        !RegExp(r'\d').hasMatch(newPassword)) {
      setState(
        () => _errorText = 'ពាក្យសម្ងាត់ថ្មីត្រូវមានយ៉ាងតិច ៨ តួអក្សរ និងមានទាំងអក្សរ និងលេខ',
      );
      return;
    }
    if (newPassword != confirmPassword) {
      setState(() => _errorText = 'ពាក្យសម្ងាត់ថ្មី និងបញ្ជាក់ពាក្យសម្ងាត់មិនដូចគ្នាទេ');
      return;
    }

    setState(() {
      _submitting = true;
      _errorText = null;
    });

    final result = await ref.read(customerAuthProvider.notifier).resetPassword(
          email: email,
          code: code,
          newPassword: newPassword,
        );
    if (!mounted) return;

    if (result.ok) {
      Navigator.of(context).pop();
      widget.onResetSuccess?.call(email, result.message);
    } else {
      setState(() {
        _submitting = false;
        _errorText = result.message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.of(context).viewInsets.bottom;

    return Padding(
      padding: EdgeInsets.only(bottom: bottomInset),
      child: Container(
        decoration: const BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
        ),
        padding: const EdgeInsets.fromLTRB(20, 14, 20, 24),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(
                    color: _kBorderLight,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Container(
                    width: 40,
                    height: 40,
                    decoration: BoxDecoration(
                      color: const Color(0xFFFFF7F3),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: const Icon(Icons.lock_reset_rounded, color: _kPrimaryOrange),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'កំណត់ពាក្យសម្ងាត់ឡើងវិញ',
                          style: TextStyle(
                            fontSize: 17,
                            fontWeight: FontWeight.w800,
                            color: _kTextDark,
                          ),
                        ),
                        Text(
                          _step == 0
                              ? 'បញ្ចូលអ៊ីមែលរបស់អ្នក ដើម្បីទទួលលេខកូដ OTP ៦ ខ្ទង់'
                              : 'បញ្ចូលលេខកូដ ៦ ខ្ទង់ពី Gmail និងពាក្យសម្ងាត់ថ្មី',
                          style: const TextStyle(fontSize: 12, color: _kTextMuted),
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    onPressed: _submitting ? null : () => Navigator.of(context).pop(),
                    icon: const Icon(Icons.close_rounded, color: _kTextMuted),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              if (_errorText != null) ...[
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFEF2F2),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xFFFECACA)),
                  ),
                  child: Text(
                    _errorText!,
                    style: const TextStyle(fontSize: 12.5, color: Color(0xFFB91C1C)),
                  ),
                ),
                const SizedBox(height: 12),
              ],
              if (_infoText != null && _step == 1) ...[
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: const Color(0xFFECFDF5),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xFFA7F3D0)),
                  ),
                  child: Text(
                    _infoText!,
                    style: const TextStyle(fontSize: 12.5, color: Color(0xFF047857)),
                  ),
                ),
                const SizedBox(height: 12),
              ],
              if (_step == 0) ...[
                TextField(
                  key: const Key('forgot_email_field'),
                  controller: _emailController,
                  keyboardType: TextInputType.emailAddress,
                  decoration: InputDecoration(
                    labelText: 'អ៊ីមែលគណនី',
                    hintText: 'example@gmail.com',
                    prefixIcon: const Icon(Icons.email_outlined),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                ),
                const SizedBox(height: 16),
                SizedBox(
                  height: 48,
                  child: ElevatedButton(
                    key: const Key('forgot_send_otp_btn'),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: _kPrimaryOrange,
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                    onPressed: _submitting ? null : _handleSendOtp,
                    child: _submitting
                        ? const SizedBox(
                            width: 20,
                            height: 20,
                            child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                          )
                        : const Text(
                            'ផ្ញើលេខកូដ OTP ទៅ Gmail',
                            style: TextStyle(fontWeight: FontWeight.w700),
                          ),
                  ),
                ),
              ] else ...[
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text(
                      'លេខកូដ OTP ៦ ខ្ទង់',
                      style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: _kTextDark),
                    ),
                    TextButton.icon(
                      key: const Key('reset_paste_otp_btn'),
                      onPressed: _submitting ? null : _pasteOtpFromClipboard,
                      icon: const Icon(Icons.content_paste_rounded, size: 16),
                      label: const Text('បិទភ្ជាប់ OTP', style: TextStyle(fontSize: 12.5)),
                      style: TextButton.styleFrom(foregroundColor: _kPrimaryOrange),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: List.generate(6, (i) {
                    return SizedBox(
                      width: 44,
                      height: 52,
                      child: TextField(
                        key: Key('reset_otp_$i'),
                        controller: _otpControllers[i],
                        focusNode: _otpFocusNodes[i],
                        keyboardType: TextInputType.number,
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                          fontSize: 20,
                          fontWeight: FontWeight.w800,
                          color: _kTextDark,
                        ),
                        decoration: InputDecoration(
                          counterText: '',
                          contentPadding: EdgeInsets.zero,
                          filled: true,
                          fillColor: const Color(0xFFF8F9FB),
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(12),
                            borderSide: const BorderSide(color: _kBorderLight),
                          ),
                          focusedBorder: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(12),
                            borderSide: const BorderSide(color: _kPrimaryOrange, width: 1.8),
                          ),
                        ),
                        onChanged: (v) => _handleOtpChanged(i, v),
                      ),
                    );
                  }),
                ),
                const SizedBox(height: 14),
                TextField(
                  key: const Key('reset_new_password_field'),
                  controller: _newPasswordController,
                  obscureText: _obscureNew,
                  decoration: InputDecoration(
                    labelText: 'ពាក្យសម្ងាត់ថ្មី',
                    helperText: 'យ៉ាងតិច ៨ តួអក្សរ និងមានទាំងអក្សរ និងលេខ',
                    prefixIcon: const Icon(Icons.lock_outline_rounded),
                    suffixIcon: IconButton(
                      icon: Icon(_obscureNew ? Icons.visibility_off_outlined : Icons.visibility_outlined),
                      onPressed: () => setState(() => _obscureNew = !_obscureNew),
                    ),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  key: const Key('reset_confirm_password_field'),
                  controller: _confirmPasswordController,
                  obscureText: _obscureConfirm,
                  decoration: InputDecoration(
                    labelText: 'បញ្ជាក់ពាក្យសម្ងាត់ថ្មី',
                    prefixIcon: const Icon(Icons.lock_outline_rounded),
                    suffixIcon: IconButton(
                      icon: Icon(
                        _obscureConfirm ? Icons.visibility_off_outlined : Icons.visibility_outlined,
                      ),
                      onPressed: () => setState(() => _obscureConfirm = !_obscureConfirm),
                    ),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
                  ),
                ),
                const SizedBox(height: 16),
                SizedBox(
                  height: 48,
                  child: ElevatedButton(
                    key: const Key('reset_submit_btn'),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: _kPrimaryOrange,
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                    ),
                    onPressed: _submitting ? null : _handleResetPassword,
                    child: _submitting
                        ? const SizedBox(
                            width: 20,
                            height: 20,
                            child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                          )
                        : const Text(
                            'បញ្ជាក់ និងប្តូរពាក្យសម្ងាត់ថ្មី',
                            style: TextStyle(fontWeight: FontWeight.w700),
                          ),
                  ),
                ),
                const SizedBox(height: 8),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    TextButton(
                      onPressed: _submitting ? null : () => setState(() => _step = 0),
                      child: const Text('ប្តូរអ៊ីមែល', style: TextStyle(color: _kTextMuted)),
                    ),
                    TextButton(
                      onPressed: (_submitting || _resendCooldown > 0) ? null : _handleSendOtp,
                      child: Text(
                        _resendCooldown > 0
                            ? 'ផ្ញើម្តងទៀត (${_resendCooldown}s)'
                            : 'ផ្ញើលេខកូដម្តងទៀត',
                        style: TextStyle(
                          color: _resendCooldown > 0 ? _kTextMuted : _kPrimaryOrange,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
