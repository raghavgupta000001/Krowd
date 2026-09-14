import 'package:google_sign_in/google_sign_in.dart';
import '../models/user_model.dart';
import 'api.dart';

class AuthService {
  static final _google = GoogleSignIn.instance;
  static Future<void>? _ready;
  static Future<void> _initialize() => _ready ??= _google.initialize(
    serverClientId: const String.fromEnvironment(
      'GOOGLE_CLIENT_ID',
      defaultValue:
          '1038582138858-krl5jmj73vk3776khbqia4ocgqfkkqrl.apps.googleusercontent.com',
    ),
  );

  Future<UserModel?> loginWithGoogle() async {
    await _initialize();
    final account = await _google.authenticate(scopeHint: ['email', 'profile']);
    final token = account.authentication.idToken;
    if (token == null) return null;
    return exchange(token);
  }

  Future<UserModel> exchange(String token) async {
    final response = await const EigenApi().send(
      'users/login/google',
      body: {'googleToken': token},
      login: true,
    );
    final data = response['data'];
    final user = UserModel.fromJson(data['user']);
    await MobileSession.save(data['token'], user);
    return user;
  }

  Future<void> logout() async {
    try {
      await const EigenApi().send('users/logout', body: {});
    } on ApiFailure {
      // Local sign-out must also work offline.
    } finally {
      await MobileSession.clear();
    }
    try {
      await _initialize();
      await _google.signOut();
    } on Exception {
      // The Eigen session is already cleared.
    }
  }
}
