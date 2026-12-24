import 'dart:convert';
import 'package:krowd/models/user_model.dart';
import 'package:krowd/services/api.dart';
import 'package:krowd/services/event_service.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  const events = EventService();
  setUp(() async {
    FlutterSecureStorage.setMockInitialValues({});
    await MobileSession.save('session', UserModel.fromJson({'name': 'Member'}));
  });

  test('team attendance counts people even when team status is mixed', () {
    final record = Roster.fromJson({
      'type': 'TEAM',
      'canExport': true,
      'data': [
        {
          'teamName': 'Coders',
          'teamStatus': 'REGISTERED',
          'members': [
            {'name': 'A', 'status': 'IN'},
            {'name': 'B', 'status': 'OUT'},
            {'name': 'C', 'status': 'REGISTERED'},
          ],
        },
      ],
    });
    expect(record.withStatus('IN').single.name, 'A');
    expect(record.withStatus('OUT').single.name, 'B');
    expect(record.people.length, 3);
    expect(record.canExport, isTrue);
    expect(
      Roster.fromJson([
        {
          'user': {'name': 'Legacy'},
        },
      ]).people.single.name,
      'Legacy',
    );
  });
  test('a rejected roster cannot be mistaken for an empty event', () async {
    await http.runWithClient(
      () async {
        await expectLater(
          events.fetchAttendees('one'),
          throwsA(isA<ApiFailure>().having((e) => e.status, 'status', 403)),
        );
      },
      () => MockClient(
        (req) async => http.Response('{"message":"Access denied"}', 403),
      ),
    );
  });
  test(
    'a lost scan response reuses the request key and the signed-in account',
    () async {
      final keys = <String>[];
      await http.runWithClient(
        () async {
          expect(
            await events.submitScan('one', ' pass ', 'IN'),
            'Member marked IN',
          );
        },
        () => MockClient((req) async {
          expect(req.url.toString(), '$apiBase/events/one/scan');
          expect(req.headers['authorization'], 'Bearer session');
          expect(jsonDecode(req.body), {
            'scanType': 'IN',
            'qrCodeIdentifier': 'pass',
          });
          keys.add(req.headers['idempotency-key']!);
          if (keys.length == 1) throw http.ClientException('Disconnected');
          return http.Response('{"message":"Member marked IN"}', 200);
        }),
      );
      expect(keys.length, 2);
      expect(keys.first, keys.last);
    },
  );
  test('expired session is cleared on 401', () async {
    await http.runWithClient(() async {
      await expectLater(events.fetchMyEvents(), throwsA(isA<ApiFailure>()));
      expect(await MobileSession.read(), isNull);
    }, () => MockClient((req) async => http.Response('', 401)));
  });
}
