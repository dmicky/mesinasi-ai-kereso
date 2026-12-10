<?php
/**
 * Plugin Name:       Mesi Nasi AI receptkereső
 * Plugin URI:        https://github.com/dmicky/mesinasi-ai-kereso
 * Description:       AI receptkereső widget a mesinasi.hu-hoz. Egy kattintással ki- és bekapcsolható, és van teszt mód is, amikor csak a bejelentkezett adminok látják.
 * Version:           1.3.1
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            Demeter Miklós
 * License:           GPL-2.0-or-later
 * Text Domain:       mesinasi-ai-kereso
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'MESINASI_AI_OPTION', 'mesinasi_ai_opts' );
define( 'MESINASI_AI_VERSION', '1.3.1' );   // egyezzen a fenti Version sorral
define( 'MESINASI_AI_REPO', 'https://github.com/dmicky/mesinasi-ai-kereso' );
define( 'MESINASI_AI_UPDATE_URL', 'https://raw.githubusercontent.com/dmicky/mesinasi-ai-kereso/main/update.json' );

/**
 * Alapértelmezett beállítások.
 */
function mesinasi_ai_defaults() {
	return array(
		'enabled'     => 1,
		'audience'    => 'admins',     // everyone | admins – telepítéskor teszt módban indul
		'ai_webhook'  => 'https://n8n.connectsoft.hu/webhook/mesinasi-ai',
		'log_webhook' => 'https://n8n.connectsoft.hu/webhook/mesinasi-log',
		'contact_url' => 'https://mesinasi.hu/kapcsolat/',
		'max_turns'   => 5,
		'results'     => 3,
		'greeting'    => 'Szia! Én a Mesi Nasi receptkeresője vagyok. Írd le, mit keresel – alapanyagot, alkalmat vagy hangulatot is – és megmutatom, hol találod.',
		'chips'       => "Karácsonyi sütemények\nGluténmentes süti\nMaradék krumplipüréből\nGyors vacsora",
		'placeholder' => 'pl. almás süti, gyors vacsora',
		'secret'      => '',    // titkos kulcs az n8n felé; ha ki van töltve, az AI-kérések a WordPressen át mennek
		'rate_limit'  => 8,     // AI-kérés / 10 perc / IP-cím
		'daily_cap'   => 300,   // AI-kérés / nap összesen
	);
}

function mesinasi_ai_opts() {
	$o = get_option( MESINASI_AI_OPTION, array() );
	return wp_parse_args( is_array( $o ) ? $o : array(), mesinasi_ai_defaults() );
}

/* -------------------------------------------------------------------------
 *  A widget betöltése
 * ---------------------------------------------------------------------- */

function mesinasi_ai_should_load() {
	$o = mesinasi_ai_opts();

	if ( empty( $o['enabled'] ) ) {
		return false;                       // teljesen kikapcsolva
	}
	if ( is_admin() || is_feed() || is_robots() ) {
		return false;
	}
	if ( 'admins' === $o['audience'] && ! current_user_can( 'manage_options' ) ) {
		return false;                       // teszt mód: csak adminnak
	}
	return true;
}

add_action( 'wp_enqueue_scripts', 'mesinasi_ai_enqueue' );
function mesinasi_ai_enqueue() {
	if ( ! mesinasi_ai_should_load() ) {
		return;
	}

	$o   = mesinasi_ai_opts();
	$rel = 'assets/mesinasi-ai-kereso.js';
	$abs = plugin_dir_path( __FILE__ ) . $rel;

	wp_enqueue_script(
		'mesinasi-ai-kereso',
		plugins_url( $rel, __FILE__ ),
		array(),
		file_exists( $abs ) ? filemtime( $abs ) : '1.0.0',   // így a frissítés mindig átmegy a cache-en
		true
	);

	$cfg = array(
		// Titkos kulccsal az n8n-cím nem kerül ki a böngészőbe: a widget a saját végpontunkat hívja.
		'AI_WEBHOOK'  => ( '' !== $o['secret'] && '' !== $o['ai_webhook'] )
			? esc_url_raw( rest_url( 'mesinasi-ai/v1/ask' ) )
			: $o['ai_webhook'],
		'LOG_WEBHOOK' => $o['log_webhook'],
		'CONTACT_URL' => $o['contact_url'],
		'RECIPES_URL' => home_url( '/receptek/' ),
		'MAX_TURNS'   => (int) $o['max_turns'],
		'RESULTS'     => (int) $o['results'],
		'GREETING'    => (string) $o['greeting'],
		'CHIPS'       => array_values( array_filter( array_map( 'trim', explode( "\n", (string) $o['chips'] ) ) ) ),
		'PLACEHOLDER' => (string) $o['placeholder'],
	);

	wp_add_inline_script(
		'mesinasi-ai-kereso',
		'window.MESINASI_AI_CFG = ' . wp_json_encode( $cfg ) . ';',
		'before'
	);
}

/* -------------------------------------------------------------------------
 *  Figyelmeztetés az admin sávban, ha teszt módban van
 * ---------------------------------------------------------------------- */

add_action( 'admin_bar_menu', 'mesinasi_ai_admin_bar', 100 );
function mesinasi_ai_admin_bar( $bar ) {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	$o = mesinasi_ai_opts();

	if ( empty( $o['enabled'] ) ) {
		$title = '⏻ Receptkereső: KI';
	} elseif ( 'admins' === $o['audience'] ) {
		$title = '👁 Receptkereső: teszt mód';
	} else {
		return;   // normál üzem: ne foglaljon helyet
	}

	$bar->add_node( array(
		'id'    => 'mesinasi-ai-status',
		'title' => $title,
		'href'  => admin_url( 'options-general.php?page=mesinasi-ai-kereso' ),
		'meta'  => array( 'title' => 'Mesi Nasi AI receptkereső beállításai' ),
	) );
}

/* -------------------------------------------------------------------------
 *  Beállítási oldal
 * ---------------------------------------------------------------------- */

add_action( 'admin_menu', 'mesinasi_ai_menu' );
function mesinasi_ai_menu() {
	add_options_page(
		'AI receptkereső',
		'AI receptkereső',
		'manage_options',
		'mesinasi-ai-kereso',
		'mesinasi_ai_page'
	);
}

add_filter( 'plugin_action_links_' . plugin_basename( __FILE__ ), 'mesinasi_ai_action_link' );
function mesinasi_ai_action_link( $links ) {
	$url = admin_url( 'options-general.php?page=mesinasi-ai-kereso' );
	array_unshift( $links, '<a href="' . esc_url( $url ) . '">Beállítások</a>' );
	return $links;
}

add_action( 'admin_init', 'mesinasi_ai_register' );
function mesinasi_ai_register() {
	register_setting(
		'mesinasi_ai_group',
		MESINASI_AI_OPTION,
		array( 'sanitize_callback' => 'mesinasi_ai_sanitize' )
	);
}

function mesinasi_ai_sanitize( $in ) {
	$d   = mesinasi_ai_defaults();
	$in  = is_array( $in ) ? $in : array();
	$out = array();

	$out['enabled']     = empty( $in['enabled'] ) ? 0 : 1;
	$out['audience']    = ( isset( $in['audience'] ) && 'admins' === $in['audience'] ) ? 'admins' : 'everyone';
	$out['ai_webhook']  = isset( $in['ai_webhook'] )  ? esc_url_raw( trim( $in['ai_webhook'] ) )  : '';
	$out['log_webhook'] = isset( $in['log_webhook'] ) ? esc_url_raw( trim( $in['log_webhook'] ) ) : '';
	$out['contact_url'] = isset( $in['contact_url'] ) && '' !== trim( $in['contact_url'] )
		? esc_url_raw( trim( $in['contact_url'] ) )
		: $d['contact_url'];
	$out['max_turns']   = min( 20, max( 1, (int) ( $in['max_turns'] ?? $d['max_turns'] ) ) );
	$out['results']     = min( 5,  max( 1, (int) ( $in['results']   ?? $d['results'] ) ) );
	$out['greeting']    = isset( $in['greeting'] ) && '' !== trim( (string) $in['greeting'] )
		? sanitize_textarea_field( (string) $in['greeting'] ) : $d['greeting'];
	$out['chips']       = isset( $in['chips'] ) ? sanitize_textarea_field( (string) $in['chips'] ) : $d['chips'];
	$out['placeholder'] = isset( $in['placeholder'] ) ? sanitize_text_field( (string) $in['placeholder'] ) : $d['placeholder'];
	$out['rate_limit']  = min( 60,   max( 1,  (int) ( $in['rate_limit'] ?? $d['rate_limit'] ) ) );
	$out['daily_cap']   = min( 5000, max( 10, (int) ( $in['daily_cap']  ?? $d['daily_cap'] ) ) );

	// A titkos kulcs mezője üresen marad a felületen: üres beküldés = a régi megtartása.
	$old           = mesinasi_ai_opts();
	$new_secret    = isset( $in['secret'] ) ? trim( (string) $in['secret'] ) : '';
	$out['secret'] = ( '' !== $new_secret ) ? sanitize_text_field( $new_secret ) : $old['secret'];
	if ( ! empty( $in['secret_clear'] ) ) {
		$out['secret'] = '';
	}

	return $out;
}

function mesinasi_ai_page() {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	$o = mesinasi_ai_opts();
	$n = MESINASI_AI_OPTION;
	?>
	<div class="wrap">
		<h1>AI receptkereső</h1>

		<?php if ( empty( $o['enabled'] ) ) : ?>
			<div class="notice notice-warning inline" style="margin:16px 0">
				<p><strong>A kereső jelenleg ki van kapcsolva.</strong> A látogatók nem látják a gombot.</p>
			</div>
		<?php elseif ( 'admins' === $o['audience'] ) : ?>
			<div class="notice notice-info inline" style="margin:16px 0">
				<p><strong>Teszt mód.</strong> A keresőt csak a bejelentkezett adminok látják, a látogatók nem.</p>
			</div>
		<?php else : ?>
			<div class="notice notice-success inline" style="margin:16px 0">
				<p><strong>A kereső él</strong>, és minden látogató látja.</p>
			</div>
		<?php endif; ?>

		<form method="post" action="options.php">
			<?php settings_fields( 'mesinasi_ai_group' ); ?>

			<h2 class="title">Megjelenés</h2>
			<table class="form-table" role="presentation">
				<tr>
					<th scope="row">Kereső</th>
					<td>
						<label>
							<input type="checkbox" name="<?php echo esc_attr( $n ); ?>[enabled]" value="1"
								<?php checked( ! empty( $o['enabled'] ) ); ?>>
							Bekapcsolva
						</label>
						<p class="description">
							Ha kiveszed a pipát, a widget azonnal eltűnik az oldalról. Semmi más nem változik,
							és bármikor visszakapcsolható.
						</p>
					</td>
				</tr>
				<tr>
					<th scope="row">Kinek látszik</th>
					<td>
						<fieldset>
							<label style="display:block;margin-bottom:6px">
								<input type="radio" name="<?php echo esc_attr( $n ); ?>[audience]" value="everyone"
									<?php checked( 'everyone', $o['audience'] ); ?>>
								Minden látogatónak
							</label>
							<label style="display:block">
								<input type="radio" name="<?php echo esc_attr( $n ); ?>[audience]" value="admins"
									<?php checked( 'admins', $o['audience'] ); ?>>
								Csak a bejelentkezett adminoknak <em>(teszt mód)</em>
							</label>
						</fieldset>
						<p class="description">
							Teszt módban nyugodtan lehet átdolgozni a keresőt élesben is: te látod és próbálhatod,
							a látogatók nem találkoznak vele.
						</p>
					</td>
				</tr>
			</table>

			<h2 class="title">Szövegek</h2>
			<table class="form-table" role="presentation">
				<tr>
					<th scope="row"><label for="mn-greet">Köszöntő szöveg</label></th>
					<td>
						<textarea id="mn-greet" class="large-text" rows="3"
							name="<?php echo esc_attr( $n ); ?>[greeting]"><?php echo esc_textarea( $o['greeting'] ); ?></textarea>
						<p class="description">Ezt írja ki a kereső, amikor a látogató megnyitja. Ha üresen mented, visszaáll az alapszöveg.</p>
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="mn-chips">Javaslatgombok</label></th>
					<td>
						<textarea id="mn-chips" class="regular-text" rows="5"
							name="<?php echo esc_attr( $n ); ?>[chips]"><?php echo esc_textarea( $o['chips'] ); ?></textarea>
						<p class="description">Soronként egy gomb, legfeljebb 6. Kattintásra a gomb szövegére keres. Szezononként érdemes cserélni. Üresen hagyva nem jelennek meg gombok.</p>
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="mn-ph">Példaszöveg a beviteli mezőben</label></th>
					<td>
						<input id="mn-ph" type="text" class="regular-text"
							name="<?php echo esc_attr( $n ); ?>[placeholder]" value="<?php echo esc_attr( $o['placeholder'] ); ?>">
					</td>
				</tr>
			</table>

			<h2 class="title">Viselkedés</h2>
			<table class="form-table" role="presentation">
				<tr>
					<th scope="row"><label for="mn-turns">Kérdések száma</label></th>
					<td>
						<input id="mn-turns" type="number" min="1" max="20" class="small-text"
							name="<?php echo esc_attr( $n ); ?>[max_turns]"
							value="<?php echo esc_attr( $o['max_turns'] ); ?>">
						<p class="description">Ennyi kérdés után a beszélgetés lezárul, és a kapcsolati űrlapra irányít. Ez kereső, nem csevegő.</p>
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="mn-res">Ajánlott receptek</label></th>
					<td>
						<input id="mn-res" type="number" min="1" max="5" class="small-text"
							name="<?php echo esc_attr( $n ); ?>[results]"
							value="<?php echo esc_attr( $o['results'] ); ?>">
						<p class="description">Hány recept-linket adjon egy válaszban.</p>
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="mn-contact">Kapcsolati oldal</label></th>
					<td>
						<input id="mn-contact" type="url" class="regular-text"
							name="<?php echo esc_attr( $n ); ?>[contact_url]"
							value="<?php echo esc_attr( $o['contact_url'] ); ?>">
					</td>
				</tr>
			</table>

			<h2 class="title">AI és naplózás (n8n)</h2>
			<p class="description" style="max-width:640px">
				Ha mindkét mezőt üresen hagyod, a kereső akkor is működik: marad a beépített,
				ingyenes keresés az oldal receptjei között. Az AI csak akkor hívódik, ha a beépített
				keresés bizonytalan.
			</p>
			<table class="form-table" role="presentation">
				<tr>
					<th scope="row"><label for="mn-ai">AI webhook</label></th>
					<td>
						<input id="mn-ai" type="url" class="large-text code"
							name="<?php echo esc_attr( $n ); ?>[ai_webhook]"
							value="<?php echo esc_attr( $o['ai_webhook'] ); ?>"
							placeholder="üres = AI kikapcsolva">
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="mn-log">Napló webhook</label></th>
					<td>
						<input id="mn-log" type="url" class="large-text code"
							name="<?php echo esc_attr( $n ); ?>[log_webhook]"
							value="<?php echo esc_attr( $o['log_webhook'] ); ?>"
							placeholder="üres = naplózás kikapcsolva">
						<p class="description">Ebből készül a heti összefoglaló arról, mit kerestek és mire nem volt találat.</p>
					</td>
				</tr>
			</table>

			<h2 class="title">Védelem az AI-költség ellen</h2>
			<p class="description" style="max-width:640px">
				Ha itt megadsz egy titkos kulcsot, az AI-kérések nem közvetlenül az n8n-hez mennek, hanem ezen
				az oldalon keresztül. Így az n8n címe nem látszik a böngészőben, és az alábbi korlátok érvényesek.
				Ugyanezt a kulcsot kell beállítani az n8n webhook „Header Auth" hitelesítésében
				(fejléc neve: <code>X-Mesinasi-Key</code>).
			</p>
			<table class="form-table" role="presentation">
				<tr>
					<th scope="row"><label for="mn-secret">Titkos kulcs</label></th>
					<td>
						<input id="mn-secret" type="password" class="regular-text" autocomplete="new-password"
							name="<?php echo esc_attr( $n ); ?>[secret]" value=""
							placeholder="<?php echo '' !== $o['secret'] ? 'be van állítva – csak cseréhez írj ide' : 'nincs beállítva'; ?>">
						<?php if ( '' !== $o['secret'] ) : ?>
							<label style="margin-left:12px">
								<input type="checkbox" name="<?php echo esc_attr( $n ); ?>[secret_clear]" value="1"> Kulcs törlése
							</label>
							<p class="description"><strong>Állapot:</strong> védett mód – az AI-kérések a WordPressen át mennek.</p>
						<?php else : ?>
							<p class="description"><strong>Állapot:</strong> nincs kulcs – a widget közvetlenül az AI webhookot hívja.</p>
						<?php endif; ?>
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="mn-rate">Korlát IP-címenként</label></th>
					<td>
						<input id="mn-rate" type="number" min="1" max="60" class="small-text"
							name="<?php echo esc_attr( $n ); ?>[rate_limit]" value="<?php echo esc_attr( $o['rate_limit'] ); ?>">
						AI-kérés / 10 perc
						<p class="description">Efölött az adott látogatónak csak a beépített kereső válaszol.</p>
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="mn-cap">Napi plafon</label></th>
					<td>
						<input id="mn-cap" type="number" min="10" max="5000" class="small-text"
							name="<?php echo esc_attr( $n ); ?>[daily_cap]" value="<?php echo esc_attr( $o['daily_cap'] ); ?>">
						AI-kérés / nap összesen
						<?php $mn_day = mesinasi_ai_daily_count(); ?>
						<p class="description">Ma eddig: <strong><?php echo (int) $mn_day; ?></strong> AI-kérés. A plafon elérése után aznapra a kereső AI nélkül működik tovább.</p>
					</td>
				</tr>
			</table>

			<?php submit_button( 'Mentés' ); ?>
		</form>
	</div>
	<?php
}

/* -------------------------------------------------------------------------
 *  Frissítés a GitHub repóból
 *
 *  A repó gyökerében lévő update.json mondja meg a legfrissebb verziót és a
 *  letölthető zip címét. Ha az újabb, mint a telepített, a WordPress a
 *  Bővítmények oldalon a szokásos "Frissítés érhető el" linket mutatja.
 * ---------------------------------------------------------------------- */

function mesinasi_ai_remote_info( $force = false ) {
	$cached = get_transient( 'mesinasi_ai_update' );
	if ( ! $force && false !== $cached ) {
		return is_array( $cached ) ? $cached : array();
	}

	$info = array();
	$res  = wp_remote_get( MESINASI_AI_UPDATE_URL, array(
		'timeout' => 8,
		'headers' => array( 'Accept' => 'application/json' ),
	) );

	if ( ! is_wp_error( $res ) && 200 === (int) wp_remote_retrieve_response_code( $res ) ) {
		$d = json_decode( wp_remote_retrieve_body( $res ), true );
		// Csak a saját repónkból fogadunk el csomagot.
		$ok_prefix = 'https://raw.githubusercontent.com/dmicky/mesinasi-ai-kereso/';
		if ( is_array( $d )
			&& ! empty( $d['version'] ) && preg_match( '/^\d+\.\d+\.\d+$/', $d['version'] )
			&& ! empty( $d['download_url'] ) && 0 === strpos( $d['download_url'], $ok_prefix ) ) {
			$info = array(
				'version'      => $d['version'],
				'download_url' => esc_url_raw( $d['download_url'] ),
				'tested'       => isset( $d['tested'] ) ? sanitize_text_field( $d['tested'] ) : '',
				'changelog'    => isset( $d['changelog'] ) ? wp_kses_post( $d['changelog'] ) : '',
			);
		}
	}

	// Sikertelen lekérésnél rövidebb ideig jegyezzük meg, hogy hamar újrapróbálja.
	set_transient( 'mesinasi_ai_update', $info, $info ? HOUR_IN_SECONDS : 10 * MINUTE_IN_SECONDS );
	return $info;
}

add_filter( 'pre_set_site_transient_update_plugins', 'mesinasi_ai_check_update' );
function mesinasi_ai_check_update( $transient ) {
	if ( ! is_object( $transient ) ) {
		return $transient;
	}
	// A Vezérlőpult → Frissítések „Ellenőrzés újra" gombja a saját gyorsítótárunkat is megkerüli.
	$force = is_admin() && ! empty( $_GET['force-check'] ) && current_user_can( 'update_plugins' ); // phpcs:ignore WordPress.Security.NonceVerification
	$info  = mesinasi_ai_remote_info( $force );
	if ( empty( $info['version'] ) ) {
		return $transient;
	}

	$file = plugin_basename( __FILE__ );
	$item = (object) array(
		'id'          => MESINASI_AI_REPO,
		'slug'        => 'mesinasi-ai-kereso',
		'plugin'      => $file,
		'new_version' => $info['version'],
		'url'         => MESINASI_AI_REPO,
		'package'     => $info['download_url'],
		'tested'      => $info['tested'],
	);

	if ( version_compare( $info['version'], MESINASI_AI_VERSION, '>' ) ) {
		$transient->response[ $file ] = $item;
	} else {
		$transient->no_update[ $file ] = $item;
	}
	return $transient;
}

// A "Részletek megtekintése" ablak tartalma.
add_filter( 'plugins_api', 'mesinasi_ai_plugin_info', 10, 3 );
function mesinasi_ai_plugin_info( $result, $action, $args ) {
	if ( 'plugin_information' !== $action || empty( $args->slug ) || 'mesinasi-ai-kereso' !== $args->slug ) {
		return $result;
	}
	$info = mesinasi_ai_remote_info();
	return (object) array(
		'name'          => 'Mesi Nasi AI receptkereső',
		'slug'          => 'mesinasi-ai-kereso',
		'version'       => ! empty( $info['version'] ) ? $info['version'] : MESINASI_AI_VERSION,
		'author'        => 'Demeter Miklós',
		'homepage'      => MESINASI_AI_REPO,
		'download_link' => ! empty( $info['download_url'] ) ? $info['download_url'] : '',
		'sections'      => array(
			'description' => 'AI receptkereső widget a mesinasi.hu-hoz.',
			'changelog'   => ! empty( $info['changelog'] ) ? $info['changelog'] : 'Lásd: ' . esc_url( MESINASI_AI_REPO ) . '/blob/main/CHANGELOG.md',
		),
	);
}

// Frissítés után azonnal ürítjük a gyorsítótárat.
add_action( 'upgrader_process_complete', function () {
	delete_transient( 'mesinasi_ai_update' );
} );

/* -------------------------------------------------------------------------
 *  „Frissítés keresése" link a Bővítmények oldalon
 * ---------------------------------------------------------------------- */

add_filter( 'plugin_row_meta', 'mesinasi_ai_row_meta', 10, 2 );
function mesinasi_ai_row_meta( $links, $file ) {
	if ( plugin_basename( __FILE__ ) !== $file || ! current_user_can( 'update_plugins' ) ) {
		return $links;
	}
	$url     = wp_nonce_url( admin_url( 'plugins.php?mesinasi_ai_check=1' ), 'mesinasi_ai_check' );
	$links[] = '<a href="' . esc_url( $url ) . '">Frissítés keresése</a>';
	return $links;
}

add_action( 'admin_init', 'mesinasi_ai_manual_check' );
function mesinasi_ai_manual_check() {
	if ( empty( $_GET['mesinasi_ai_check'] ) ) {
		return;
	}
	if ( ! current_user_can( 'update_plugins' ) ) {
		return;
	}
	check_admin_referer( 'mesinasi_ai_check' );

	delete_transient( 'mesinasi_ai_update' );
	delete_site_transient( 'update_plugins' );   // a WordPress újra lekérdez minden bővítményt
	wp_safe_redirect( admin_url( 'plugins.php?mesinasi_ai_checked=1' ) );
	exit;
}

add_action( 'admin_notices', 'mesinasi_ai_checked_notice' );
function mesinasi_ai_checked_notice() {
	if ( empty( $_GET['mesinasi_ai_checked'] ) || ! current_user_can( 'update_plugins' ) ) { // phpcs:ignore WordPress.Security.NonceVerification
		return;
	}
	$info = mesinasi_ai_remote_info();
	if ( ! empty( $info['version'] ) && version_compare( $info['version'], MESINASI_AI_VERSION, '>' ) ) {
		$msg = 'AI receptkereső: elérhető a ' . esc_html( $info['version'] ) . ' verzió – a bővítmény soránál frissíthető.';
	} elseif ( ! empty( $info['version'] ) ) {
		$msg = 'AI receptkereső: a legfrissebb verzió van telepítve (' . esc_html( MESINASI_AI_VERSION ) . ').';
	} else {
		$msg = 'AI receptkereső: a frissítési adatok most nem érhetők el, próbáld meg pár perc múlva.';
	}
	echo '<div class="notice notice-info is-dismissible"><p>' . $msg . '</p></div>'; // phpcs:ignore WordPress.Security.EscapeOutput
}

/* -------------------------------------------------------------------------
 *  Védett AI-végpont: /wp-json/mesinasi-ai/v1/ask
 *
 *  A widget ide küldi a bizonytalan kereséseket. Mi ellenőrizzük a korlátokat,
 *  megtisztítjuk a bemenetet, és a titkos kulccsal továbbítjuk az n8n-nek.
 *  A kulcs soha nem kerül ki a böngészőbe.
 * ---------------------------------------------------------------------- */

function mesinasi_ai_daily_count() {
	$d = get_option( 'mesinasi_ai_daily', array() );
	return ( is_array( $d ) && isset( $d['d'], $d['c'] ) && gmdate( 'Y-m-d' ) === $d['d'] ) ? (int) $d['c'] : 0;
}

/**
 * A blog teljes tartalomlistája (cím, URL, kategóriák) az AI számára.
 * A szerveren állítjuk össze, így a böngésző nem tudja meghamisítani, és 1 órára gyorsítótárazzuk.
 */
function mesinasi_ai_catalog() {
	$cat = get_transient( 'mesinasi_ai_catalog' );
	if ( is_array( $cat ) && $cat ) {
		return $cat;
	}
	$cat   = array();
	$posts = get_posts( array(
		'post_type'      => 'post',
		'post_status'    => 'publish',
		'numberposts'    => 600,
		'orderby'        => 'date',
		'order'          => 'DESC',
		'no_found_rows'  => true,
	) );
	foreach ( $posts as $post ) {
		$names = wp_get_post_categories( $post->ID, array( 'fields' => 'names' ) );
		$cat[] = array(
			't' => html_entity_decode( wp_strip_all_tags( get_the_title( $post ) ), ENT_QUOTES, 'UTF-8' ),
			'u' => get_permalink( $post ),
			'c' => is_array( $names ) ? implode( ', ', $names ) : '',
		);
	}
	set_transient( 'mesinasi_ai_catalog', $cat, HOUR_IN_SECONDS );
	return $cat;
}
add_action( 'save_post_post', function () {
	delete_transient( 'mesinasi_ai_catalog' );
} );

function mesinasi_ai_empty_response() {
	$r = new WP_REST_Response( array( 'answer' => '', 'links' => array() ), 200 );
	$r->header( 'Cache-Control', 'no-store' );
	return $r;
}

add_action( 'rest_api_init', function () {
	register_rest_route( 'mesinasi-ai/v1', '/ask', array(
		'methods'             => 'POST',
		'callback'            => 'mesinasi_ai_proxy',
		'permission_callback' => '__return_true',   // nyilvános végpont; a védelmet a korlátok adják
	) );
} );

function mesinasi_ai_proxy( WP_REST_Request $req ) {
	$o = mesinasi_ai_opts();
	if ( empty( $o['enabled'] ) || '' === $o['secret'] || '' === $o['ai_webhook'] ) {
		return mesinasi_ai_empty_response();
	}

	// --- bemenet tisztítása ---
	$p = $req->get_json_params();
	$p = is_array( $p ) ? $p : array();
	$q = isset( $p['q'] ) ? trim( wp_strip_all_tags( (string) $p['q'] ) ) : '';
	$q = function_exists( 'mb_substr' ) ? mb_substr( $q, 0, 200 ) : substr( $q, 0, 200 );
	if ( '' === $q ) {
		return mesinasi_ai_empty_response();
	}

	// A jelölteket nem a böngészőtől fogadjuk el: a teljes tartalomlistát a szerver adja.
	$cands = mesinasi_ai_catalog();
	if ( ! $cands ) {
		return mesinasi_ai_empty_response();
	}
	$urls = array();
	foreach ( $cands as $c ) {
		$urls[ $c['u'] ] = true;
	}

	// --- korlát IP-címenként (10 perces ablak) ---
	$ip  = isset( $_SERVER['REMOTE_ADDR'] ) ? (string) $_SERVER['REMOTE_ADDR'] : '0';
	$key = 'mnai_rl_' . md5( $ip );
	$win = 10 * MINUTE_IN_SECONDS;
	$rl  = get_transient( $key );
	if ( ! is_array( $rl ) || ! isset( $rl['c'], $rl['t'] ) || ( time() - (int) $rl['t'] ) >= $win ) {
		$rl = array( 'c' => 0, 't' => time() );
	}
	if ( (int) $rl['c'] >= (int) $o['rate_limit'] ) {
		return mesinasi_ai_empty_response();
	}

	// --- napi plafon ---
	$today = gmdate( 'Y-m-d' );
	$count = mesinasi_ai_daily_count();
	if ( $count >= (int) $o['daily_cap'] ) {
		return mesinasi_ai_empty_response();
	}

	$rl['c'] = (int) $rl['c'] + 1;
	set_transient( $key, $rl, max( 1, $win - ( time() - (int) $rl['t'] ) ) );
	update_option( 'mesinasi_ai_daily', array( 'd' => $today, 'c' => $count + 1 ), false );

	// --- továbbítás az n8n-nek a titkos kulccsal ---
	$res = wp_remote_post( $o['ai_webhook'], array(
		'timeout' => 25,
		'headers' => array(
			'Content-Type'   => 'application/json',
			'X-Mesinasi-Key' => $o['secret'],
		),
		'body'    => wp_json_encode( array(
			'q'          => $q,
			'sid'        => isset( $p['sid'] ) ? substr( sanitize_text_field( (string) $p['sid'] ), 0, 24 ) : '',
			'turn'       => isset( $p['turn'] ) ? (int) $p['turn'] : 0,
			'candidates' => $cands,
		) ),
	) );

	if ( is_wp_error( $res ) || 200 !== (int) wp_remote_retrieve_response_code( $res ) ) {
		return mesinasi_ai_empty_response();
	}
	$d = json_decode( wp_remote_retrieve_body( $res ), true );
	if ( ! is_array( $d ) ) {
		return mesinasi_ai_empty_response();
	}

	// --- kimenet ellenőrzése: csak általunk beküldött linkek mehetnek vissza ---
	$links = array();
	if ( ! empty( $d['links'] ) && is_array( $d['links'] ) ) {
		foreach ( array_slice( $d['links'], 0, 3 ) as $l ) {
			if ( is_array( $l ) && ! empty( $l['url'] ) && isset( $urls[ $l['url'] ] ) ) {
				$links[] = array(
					'title' => isset( $l['title'] ) ? sanitize_text_field( (string) $l['title'] ) : '',
					'url'   => $l['url'],
				);
			}
		}
	}
	$answer = isset( $d['answer'] ) ? sanitize_text_field( (string) $d['answer'] ) : '';
	$answer = function_exists( 'mb_substr' ) ? mb_substr( $answer, 0, 400 ) : substr( $answer, 0, 400 );

	$r = new WP_REST_Response( array( 'answer' => $answer, 'links' => $links ), 200 );
	$r->header( 'Cache-Control', 'no-store' );
	return $r;
}
