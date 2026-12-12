import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/core/network/dio_client.dart';
import 'package:flutter_app/features/auth/presentation/widgets/forgot_password_sheet.dart';

class _FakeResetAdapter implements HttpClientAdapter {
  final List<({String path, Map<String, dynamic> body})> requests = [];
  String expectedOtp = '482913';

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final body = options.data is Map
        ? Map<String, dynamic>.from(options.data as Map)
        : <String, dynamic>{};
    requests.add((path: options.path, body: body));

    if (options.path.endsWith('/auth/customer/forgot-password')) {
      return ResponseBody.fromString(
        jsonEncode({
          'success': true,
          'message': 'ប្រសិនបើអ៊ីមែលនេះមានក្នុងប្រព័ន្ធ លេខកូដ ៦ ខ្ទង់ត្រូវបានផ្ញើទៅកាន់អ៊ីមែលរបស់អ្នកហើយ',
        }),
        200,
        headers: {
          Headers.contentTypeHeader: [Headers.jsonContentType],
        },
      );
    }

    if (options.path.endsWith('/auth/customer/reset-password')) {
      if (body['code'] != expectedOtp) {
        return ResponseBody.fromString(
          jsonEncode({
            'success': false,
            'message': 'លេខកូដសម្ងាត់មិនត្រឹមត្រូវ ឬផុតកំណត់ហើយ',
          }),
          400,
          headers: {
            Headers.contentTypeHeader: [Headers.jsonContentType],
          },
        );
      }
      return ResponseBody.fromString(
        jsonEncode({
          'success': true,
          'message': 'កំណត់ពាក្យសម្ងាត់ថ្មីដោយជោគជ័យ សូមចូលគណនីដោយប្រើពាក្យសម្ងាត់ថ្មី',
        }),
        200,
        headers: {
          Headers.contentTypeHeader: [Headers.jsonContentType],
        },
      );
    }

    return ResponseBody.fromString(
      jsonEncode({'success': false, 'message': 'Not found'}),
      404,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  testWidgets('Forgot & Reset Password E2E flow: OTP paste, server rejection, and success', (tester) async {
    final adapter = _FakeResetAdapter();
    final dio = Dio(BaseOptions(baseUrl: 'http://localhost:5000/api'))..httpClientAdapter = adapter;

    String? completedEmail;
    String? completedMessage;

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          dioProvider.overrideWithValue(dio),
        ],
        child: MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => ElevatedButton(
                key: const Key('open_forgot_sheet'),
                onPressed: () {
                  showModalBottomSheet<void>(
                    context: context,
                    isScrollControlled: true,
                    builder: (_) => ForgotPasswordSheet(
                      onResetSuccess: (email, msg) {
                        completedEmail = email;
                        completedMessage = msg;
                      },
                    ),
                  );
                },
                child: const Text('Open'),
              ),
            ),
          ),
        ),
      ),
    );

    // 1. Open bottom sheet
    await tester.tap(find.byKey(const Key('open_forgot_sheet')));
    await tester.pumpAndSettle();

    // 2. Step 1: Enter email and request OTP
    await tester.enterText(find.byKey(const Key('forgot_email_field')), 'lihour@example.com');
    await tester.tap(find.byKey(const Key('forgot_send_otp_btn')));
    await tester.pumpAndSettle();

    expect(adapter.requests.length, 1);
    expect(adapter.requests.first.path, '/auth/customer/forgot-password');
    expect(adapter.requests.first.body['email'], 'lihour@example.com');
    expect(find.byKey(const Key('reset_otp_0')), findsOneWidget);

    // 3. Step 2: Paste WRONG 6-digit OTP into first box -> server rejects with 400 (cannot bypass)
    await tester.enterText(find.byKey(const Key('reset_otp_0')), '999999');
    await tester.pump();
    await tester.enterText(find.byKey(const Key('reset_new_password_field')), 'StrongPass2026');
    await tester.enterText(find.byKey(const Key('reset_confirm_password_field')), 'StrongPass2026');
    await tester.ensureVisible(find.byKey(const Key('reset_submit_btn')));
    await tester.tap(find.byKey(const Key('reset_submit_btn')));
    await tester.pumpAndSettle();

    expect(completedEmail, isNull);
    expect(find.text('លេខកូដសម្ងាត់មិនត្រឹមត្រូវ ឬផុតកំណត់ហើយ'), findsOneWidget);

    // 4. Paste VALID 6-digit OTP -> server accepts -> sheet closes and callback fires
    await tester.enterText(find.byKey(const Key('reset_otp_0')), '482913');
    await tester.pump();
    await tester.ensureVisible(find.byKey(const Key('reset_submit_btn')));
    await tester.tap(find.byKey(const Key('reset_submit_btn')));
    await tester.pumpAndSettle();

    expect(adapter.requests.last.path, '/auth/customer/reset-password');
    expect(adapter.requests.last.body, {
      'email': 'lihour@example.com',
      'code': '482913',
      'newPassword': 'StrongPass2026',
    });
    expect(completedEmail, 'lihour@example.com');
    expect(completedMessage, isNotNull);
    expect(find.byType(ForgotPasswordSheet), findsNothing);
  });
}
