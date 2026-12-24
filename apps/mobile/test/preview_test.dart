import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:krowd/preview.dart';

void main() {
  testWidgets('the offline preview moves a sample attendee in and out', (
    tester,
  ) async {
    await tester.pumpWidget(const Preview());
    await tester.pumpAndSettle();

    Future<void> tap(String label) async {
      await tester.tap(find.text(label).last);
      await tester.pumpAndSettle();
    }

    await tap('TRY IN');
    await tap('Anika Shah');
    await tap('INSIDE');
    expect(find.text('Anika Shah'), findsOneWidget);
    await tap('TRY OUT');
    await tap('Anika Shah');
    await tap('EXITED');
    expect(find.text('Anika Shah'), findsOneWidget);
    expect(find.byType(TabBar), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  test('the preview rejects duplicate entry and resets on restart', () async {
    final demo = SampleRoster();
    await demo.submitScan('sample', 'Anika Shah', 'IN');
    await expectLater(
      demo.submitScan('sample', 'Anika Shah', 'IN'),
      throwsStateError,
    );
    expect(
      (await SampleRoster().fetchAttendees('sample')).withStatus('IN'),
      hasLength(1),
    );
  });
}
