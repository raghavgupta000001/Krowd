// Run only against tests/local-demo.cjs. Identity fixtures never reach the production API.
import 'dart:ffi';
import 'dart:io';
import 'package:sqlite3/open.dart';
import 'dart:convert';
import 'package:cryptography/cryptography.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:krowd/services/edge.dart';
import 'package:uuid/uuid.dart';
import 'package:krowd/services/api.dart';
import 'package:krowd/services/auth_service.dart';
import 'package:krowd/services/event_service.dart';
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
      final signed = jsonDecode(status.body)['signedPass'] as String;
      await expectLater(
        const KrowdApi().send('events/${event.id}/edge'),
        throwsA(isA<ApiFailure>()),
      );
      await MobileSession.storage.write(
        key: MobileSession.key,
        value: jsonEncode(volunteer),
      );
      final roster = await events.fetchAttendees(event.id);
      expect(roster.canExport, isFalse);
      expect(roster.people.single.name, attendee.name);
      sqfliteFfiInit();
      if (Platform.isLinux) {
        open.overrideFor(
          OperatingSystem.linux,
          () => DynamicLibrary.open('libsqlite3.so.0'),
        );
      }
      final database = await databaseFactoryFfiNoIsolate.openDatabase(
        inMemoryDatabasePath,
        options: OpenDatabaseOptions(version: 1, onCreate: EdgeStore.schema),
      );
      addTearDown(database.close);
      final key = await AesGcm.with256bits().newSecretKey();
      EdgeStore device(String owner) =>
          EdgeStore(database, owner, const Uuid().v4(), key, const KrowdApi());
      final a = device('a'), b = device('b');
      await a.prepare(event.id, 'North');
      await b.prepare(event.id, 'South');
      await expectLater(
        a.scan(event.id, pass, 'IN'),
        throwsA(isA<ApiFailure>()),
      );
      await expectLater(
        a.scan(event.id, signed.replaceFirst(pass, const Uuid().v4()), 'IN'),
        throwsA(isA<ApiFailure>()),
      );
      await a.scan(event.id, signed, 'IN');
      await expectLater(
        a.scan(event.id, signed, 'IN'),
        throwsA(isA<ApiFailure>()),
      );
      await b.scan(event.id, signed, 'IN');
      await b.scan(event.id, signed, 'OUT');
      expect((await device('a').events()).single['pending'], 1);
      await a.sync();
      await b.sync();
      expect((await b.conflicts(event.id)).length, 2);
      expect((await a.events()).single['pending'], 0);
      expect(
        (await events.fetchAttendees(event.id)).withStatus('IN').length,
        1,
      );
      await events.submitScan(event.id, attendee.qrCodeIdentifier, 'OUT');
      expect(
        (await events.fetchAttendees(event.id)).withStatus('OUT').length,
        1,
      );
      await const KrowdApi().send('users/logout', body: {});
      await expectLater(
        events.fetchMyEvents(),
        throwsA(isA<ApiFailure>().having((e) => e.status, 'status', 401)),
      );
    },
    skip: const String.fromEnvironment('KROWD_API_BASE') != demo,
  );
  test(
    'a mixed team remains visible to an organizer on both scan directions',
    () async {
      expect(apiBase, demo);
      FlutterSecureStorage.setMockInitialValues({});
      final login = AuthService();
      const events = EventService();
      await login.exchange('organizer');
      final event = (await events.fetchMyEvents()).singleWhere(
        (e) => e.title == 'Relay Hackathon',
      );
      final path = '${demo.replaceFirst('/v1', '/v2')}/events/${event.id}';
      Future<Map<String, dynamic>> command(
        String action,
        Map<String, dynamic> data,
      ) async {
        final token = (await MobileSession.read())!['token'];
        final headers = {
          'Authorization': 'Bearer $token',
          'Content-Type': 'application/json',
        };
        final res = action == 'status'
            ? await http.get(Uri.parse('$path/registration'), headers: headers)
            : await http.post(
                Uri.parse('$path/team'),
                headers: headers,
                body: jsonEncode({'action': action, ...data}),
              );
        expect(res.statusCode, action == 'status' ? 200 : 201);
        return jsonDecode(res.body) as Map<String, dynamic>;
      }

      await login.exchange('guest');
      final team = await command('create', {'name': 'Team test'});
      final invite = (await command('status', {}))['team']['invite'];
      await login.exchange('partner');
      await command('join', {'invite': invite});
      await login.exchange('guest');
      await command('submit', {'teamId': team['teamId']});
      final pass = (await command('status', {}))['passId'];
      await login.exchange('organizer');
      await events.submitScan(event.id, pass, 'IN');
      final inside = await events.fetchAttendees(event.id);
      expect(inside.canExport, isTrue);
      expect(inside.people.length, 2);
      expect(inside.withStatus('IN').length, 1);
      expect(inside.withStatus('REGISTERED').length, 1);
      await events.submitScan(event.id, pass, 'OUT');
      expect(
        (await events.fetchAttendees(event.id)).withStatus('OUT').length,
        1,
      );
    },
    skip: const String.fromEnvironment('KROWD_API_BASE') != demo,
  );
}
