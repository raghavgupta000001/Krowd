import 'dart:convert';
import 'package:cryptography/cryptography.dart';
import 'package:path/path.dart' as paths;
import 'package:sqflite/sqflite.dart';
import 'package:uuid/uuid.dart';
import 'api.dart';

typedef Row = Map<String, dynamic>;

class EdgeStore {
  final Database db;
  final String owner;
  final String device;
  final SecretKey key;
  final KrowdApi api;
  static final _cipher = AesGcm.with256bits();
  static const _ids = Uuid();
  EdgeStore(this.db, this.owner, this.device, this.key, this.api);

  static Future<void> schema(Database db, int _) async {
    await db.execute(
      'CREATE TABLE events(owner TEXT,id TEXT,title TEXT,gate TEXT,snapshot TEXT, PRIMARY KEY(owner,id))',
    );
    await db.execute(
      'CREATE TABLE roster(owner TEXT,id TEXT,digest TEXT,status TEXT,version INTEGER,parent TEXT, PRIMARY KEY(owner,id,digest))',
    );
    await db.execute(
      'CREATE TABLE scans(seq INTEGER PRIMARY KEY,owner TEXT,id TEXT,request TEXT UNIQUE,payload TEXT,result TEXT, label TEXT)',
    );
  }

  static Future<EdgeStore> open() async {
    final data = await MobileSession.read();
    final user = data?['user']?['_id'];
    if (user is! String || user.isEmpty) {
      throw const ApiFailure('Sign in before opening Edge.');
    }
    const storage = MobileSession.storage;
    var raw = await storage.read(key: 'edge_v1');
    if (raw == null) {
      final key = await _cipher.newSecretKey();
      raw = jsonEncode([_ids.v4(), base64.encode(await key.extractBytes())]);
      await storage.write(key: 'edge_v1', value: raw);
    }
    final pair = jsonDecode(raw);
    final db = await openDatabase(
      paths.join(await getDatabasesPath(), 'krowd-edge.db'),
      version: 1,
      onCreate: schema,
    );
    return EdgeStore(
      db,
      '$apiBase/$user',
      pair[0],
      SecretKey(base64.decode(pair[1])),
      const KrowdApi(),
    );
  }

  Future<String> _seal(Row row) async => base64.encode(
    (await _cipher.encrypt(
      utf8.encode(jsonEncode(row)),
      secretKey: key,
    )).concatenation(),
  );
  Future<Row> _decode(String value) async {
    final box = SecretBox.fromConcatenation(
      base64.decode(value),
      nonceLength: 12,
      macLength: 16,
    );
    return jsonDecode(utf8.decode(await _cipher.decrypt(box, secretKey: key)))
        as Row;
  }

  Future<List<Row>> events() => db.rawQuery(
    '''
    SELECT e.id,e.title,e.gate,
      (SELECT count(*) FROM scans s WHERE s.owner=e.owner AND s.id=e.id AND s.result IS NULL) AS pending,
      (SELECT count(*) FROM scans s WHERE s.owner=e.owner AND s.id=e.id AND s.result IS NOT NULL) AS conflicts
    FROM events e WHERE owner=? ORDER BY title''',
    [owner],
  );

  Future<List<Row>> conflicts(String id) => db.query(
    'scans',
    columns: ['label', 'result'],
    where: 'owner=? AND id=? AND result IS NOT NULL',
    whereArgs: [owner, id],
  );

  Future<void> prepare(String id, String gate) async {
    if (!RegExp(r'^[a-zA-Z0-9 _-]{1,24}$').hasMatch(gate.trim())) {
      throw const ApiFailure(
        'Enter a gate name using letters, numbers or spaces.',
      );
    }
    // A scan during a download makes that snapshot stale, even when already synced.
    final before = await db.rawQuery('SELECT total_changes() AS n');
    final snapshot = await api.send('events/$id/edge');
    if (snapshot['event'] != id) throw const ApiFailure('Wrong event.');
    final entries = snapshot.remove('entries') as List;
    final encrypted = await _seal(snapshot);
    await db.transaction((tx) async {
      if ((await tx.rawQuery('SELECT total_changes() AS n')).first['n'] !=
              before.first['n'] ||
          (await tx.query(
            'scans',
            where: 'owner=? AND id=? AND result IS NULL',
            whereArgs: [owner, id],
            limit: 1,
          )).isNotEmpty) {
        throw const ApiFailure('Sync pending scans first, then refresh.');
      }
      await tx.delete(
        'roster',
        where: 'owner=? AND id=?',
        whereArgs: [owner, id],
      );
      await tx.insert('events', {
        'owner': owner,
        'id': id,
        'title': snapshot['title'],
        'gate': gate.trim(),
        'snapshot': encrypted,
      }, conflictAlgorithm: ConflictAlgorithm.replace);
      final batch = tx.batch();
      for (final row in entries) {
        batch.insert('roster', {
          'owner': owner,
          'id': id,
          'digest': row['digest'],
          'status': row['status'],
          'version': row['version'],
        });
      }
      await batch.commit(noResult: true);
    });
  }

  Future<String> scan(String id, String code, String direction) async {
    final parts = code.split('.');
    if (parts.length != 4 ||
        parts[0] != 'K1' ||
        parts[1] != id ||
        !['IN', 'OUT'].contains(direction)) {
      throw const ApiFailure('Use the signed event QR for this gate.');
    }
    final event = (await db.query(
      'events',
      where: 'owner=? AND id=?',
      whereArgs: [owner, id],
    )).single;
    final snapshot = await _decode(event['snapshot'] as String);
    final time = DateTime.now().toUtc();
    if (time.millisecondsSinceEpoch < snapshot['issued'] - 60000 ||
        time.millisecondsSinceEpoch >= snapshot['until']) {
      throw const ApiFailure(
        'Roster expired or clock incorrect. Refresh online.',
      );
    }
    final issued = snapshot['issued'] as int;
    final captured = time.millisecondsSinceEpoch < issued
        ? DateTime.fromMillisecondsSinceEpoch(issued, isUtc: true)
        : time;
    final pub = SimplePublicKey(
      base64Url.decode(base64Url.normalize(snapshot['publicKey'])),
      type: KeyPairType.ed25519,
    );
    final valid =
        RegExp(r'^[\w-]{86}$').hasMatch(parts.last) &&
        await Ed25519().verify(
          utf8.encode(parts.take(3).join('.')),
          signature: Signature(
            base64Url.decode(base64Url.normalize(parts.last)),
            publicKey: pub,
          ),
        );
    if (!valid) throw const ApiFailure('Invalid signature. Do not admit.');
    final digest = (await Sha256().hash(
      utf8.encode(parts[2]),
    )).bytes.map((v) => v.toRadixString(16).padLeft(2, '0')).join();
    final request = _ids.v4();
    await db.transaction((tx) async {
      final current = (await tx.query(
        'events',
        where: 'owner=? AND id=?',
        whereArgs: [owner, id],
      )).single;
      if (current['snapshot'] != event['snapshot']) {
        throw const ApiFailure('Roster changed. Scan again.');
      }
      final rows = await tx.query(
        'roster',
        where: 'owner=? AND id=? AND digest=?',
        whereArgs: [owner, id, digest],
      );
      if (rows.isEmpty) {
        throw const ApiFailure('Pass missing from this roster.');
      }
      final entry = rows.single;
      if ((direction == 'IN') == (entry['status'] == 'IN')) {
        throw ApiFailure(direction == 'IN' ? 'Already inside.' : 'Not inside.');
      }
      final body = {
        'deviceId': device,
        'gate': event['gate'],
        'code': code,
        'direction': direction,
        'requestId': request,
        'capturedAt': captured.toIso8601String(),
        'version': entry['version'],
        'parent': entry['parent'],
        'issued': issued,
        'until': snapshot['until'],
        'permit': snapshot['permit'],
      };
      await tx.insert('scans', {
        'owner': owner,
        'id': id,
        'request': request,
        'payload': await _seal(body),
        'label':
            '$direction · ${event['gate']} · ${time.toLocal().toString().substring(0, 19)} · ${request.substring(0, 8)}',
      });
      await tx.update(
        'roster',
        {
          'status': direction,
          'parent': request,
          'version': (entry['version'] as int) + 1,
        },
        where: 'owner=? AND id=? AND digest=?',
        whereArgs: [owner, id, digest],
      );
    });
    return 'Provisional $direction · Saved on this phone. Sync to confirm.';
  }

  Future<void> sync() async {
    final pending = await db.query(
      'scans',
      where: 'owner=? AND result IS NULL',
      whereArgs: [owner],
      orderBy: 'seq',
    );
    for (final row in pending) {
      final body = await _decode(row['payload'] as String);
      String result;
      try {
        final reply = await api.send(
          'events/${row['id']}/edge',
          body: body,
          key: row['request'] as String,
        );
        result = reply['result'] as String;
      } on ApiFailure catch (e) {
        if (![400, 403, 404, 409].contains(e.status)) rethrow;
        result = e.message;
      }
      if (result == 'ACCEPTED') {
        await db.delete(
          'scans',
          where: 'request=?',
          whereArgs: [row['request']],
        );
      } else {
        await db.update(
          'scans',
          {'result': result, 'payload': null},
          where: 'request=?',
          whereArgs: [row['request']],
        );
      }
    }
  }
}
