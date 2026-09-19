// Run only against tests/local-demo.cjs. Identity fixtures never reach the production API.
import 'dart:convert';
import 'package:eigen/services/api.dart';
import 'package:eigen/services/auth_service.dart';
import 'package:eigen/services/event_service.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

void main() {
  const demo = 'http://127.0.0.1:5190/api/v1';
  test(
    'Flutter signs in, scans a registered guest in both directions and signs out',
    () async {
      expect(apiBase, demo);
      FlutterSecureStorage.setMockInitialValues({});
      final login = AuthService();
      const events = EventService();
      await login.exchange('volunteer');
      final event = (await events.fetchMyEvents()).single;
      expect(event.title, 'Portfolio Review');
      final volunteer = await MobileSession.read();
      final attendee = await login.exchange('student');
      final token = (await MobileSession.read())!['token'];
      final path = '${demo.replaceFirst('/v1', '/v2')}/events/${event.id}';
      final headers = {'Authorization': 'Bearer $token'};
      final joined = await http.post(Uri.parse('$path/join'), headers: headers);
      expect(joined.statusCode, 201);
      final status = await http.get(
        Uri.parse('$path/registration'),
        headers: headers,
      );
      final pass = jsonDecode(status.body)['passId'] as String;
      await MobileSession.storage.write(
        key: MobileSession.key,
        value: jsonEncode(volunteer),
      );
      final roster = await events.fetchAttendees(event.id);
      expect(roster.canExport, isFalse);
      expect(roster.people.single.name, attendee.name);
      await events.submitScan(event.id, pass, 'IN');
      expect(
        (await events.fetchAttendees(event.id)).withStatus('IN').length,
        1,
      );
      await events.submitScan(event.id, attendee.qrCodeIdentifier, 'OUT');
      expect(
        (await events.fetchAttendees(event.id)).withStatus('OUT').length,
        1,
      );
      await const EigenApi().send('users/logout', body: {});
      await expectLater(
        events.fetchMyEvents(),
        throwsA(isA<ApiFailure>().having((e) => e.status, 'status', 401)),
      );
    },
    skip: const String.fromEnvironment('EIGEN_API_BASE') != demo,
  );
}
