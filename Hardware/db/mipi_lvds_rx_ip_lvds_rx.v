//altlvds_rx BUFFER_IMPLEMENTATION="RAM" CBX_DECLARE_ALL_CONNECTED_PORTS="OFF" COMMON_RX_TX_PLL="OFF" CYCLONEII_M4K_COMPATIBILITY="ON" DATA_ALIGN_ROLLOVER=8 DATA_RATE="400.0 Mbps" DESERIALIZATION_FACTOR=8 DEVICE_FAMILY="Cyclone V" DPA_INITIAL_PHASE_VALUE=0 DPLL_LOCK_COUNT=0 DPLL_LOCK_WINDOW=0 ENABLE_DPA_ALIGN_TO_RISING_EDGE_ONLY="OFF" ENABLE_DPA_CALIBRATION="ON" ENABLE_DPA_INITIAL_PHASE_SELECTION="OFF" ENABLE_DPA_MODE="OFF" ENABLE_DPA_PLL_CALIBRATION="OFF" ENABLE_SOFT_CDR_MODE="OFF" IMPLEMENT_IN_LES="OFF" INCLOCK_BOOST=0 INCLOCK_DATA_ALIGNMENT="EDGE_ALIGNED" INCLOCK_PERIOD=5000 INCLOCK_PHASE_SHIFT=0 INPUT_DATA_RATE=400 LVDS_RX_REG_SETTING="ON" NUMBER_OF_CHANNELS=2 OUTCLOCK_RESOURCE="Dual-Regional Clock" PLL_OPERATION_MODE="NORMAL" PORT_RX_CHANNEL_DATA_ALIGN="PORT_UNUSED" PORT_RX_DATA_ALIGN="PORT_UNUSED" REFCLK_FREQUENCY="200.000000 MHz" REGISTERED_OUTPUT="ON" RX_ALIGN_DATA_REG="RISING_EDGE" SIM_DPA_IS_NEGATIVE_PPM_DRIFT="OFF" SIM_DPA_NET_PPM_VARIATION=0 SIM_DPA_OUTPUT_CLOCK_PHASE_SHIFT=0 USE_CORECLOCK_INPUT="OFF" USE_DPLL_RAWPERROR="OFF" USE_EXTERNAL_PLL="OFF" USE_NO_PHASE_SHIFT="ON" X_ON_BITSLIP="ON" rx_in rx_inclock rx_out rx_outclock ACF_BLOCK_RAM_AND_MLAB_EQUIVALENT_PAUSED_READ_CAPABILITIES="CARE" CARRY_CHAIN="MANUAL" CARRY_CHAIN_LENGTH=48 LOW_POWER_MODE="AUTO" ALTERA_INTERNAL_OPTIONS=AUTO_SHIFT_REGISTER_RECOGNITION=OFF
//VERSION_BEGIN 25.1 cbx_altaccumulate 2025:10:22:10:31:27:SC cbx_altclkbuf 2025:10:22:10:31:27:SC cbx_altddio_in 2025:10:22:10:31:27:SC cbx_altddio_out 2025:10:22:10:31:27:SC cbx_altera_syncram_nd_impl 2025:10:22:10:31:27:SC cbx_altiobuf_bidir 2025:10:22:10:31:27:SC cbx_altiobuf_in 2025:10:22:10:31:27:SC cbx_altiobuf_out 2025:10:22:10:31:27:SC cbx_altlvds_rx 2025:10:22:10:31:27:SC cbx_altpll 2025:10:22:10:31:27:SC cbx_altsyncram 2025:10:22:10:31:27:SC cbx_arriav 2025:10:22:10:31:26:SC cbx_cyclone 2025:10:22:10:31:27:SC cbx_cycloneii 2025:10:22:10:31:27:SC cbx_lpm_add_sub 2025:10:22:10:31:27:SC cbx_lpm_compare 2025:10:22:10:31:27:SC cbx_lpm_counter 2025:10:22:10:31:27:SC cbx_lpm_decode 2025:10:22:10:31:27:SC cbx_lpm_mux 2025:10:22:10:31:26:SC cbx_lpm_shiftreg 2025:10:22:10:31:26:SC cbx_maxii 2025:10:22:10:31:27:SC cbx_mgl 2025:10:22:10:31:44:SC cbx_nadder 2025:10:22:10:31:27:SC cbx_stratix 2025:10:22:10:31:27:SC cbx_stratixii 2025:10:22:10:31:26:SC cbx_stratixiii 2025:10:22:10:31:27:SC cbx_stratixv 2025:10:22:10:31:26:SC cbx_util_mgl 2025:10:22:10:31:27:SC  VERSION_END
//CBXI_INSTANCE_NAME="DE10_NANO_SoC_GHRD_soc_system_u0_ov9281_mipi_axis_top_altera_ov9281_mipi_axis_0_mipi_lvds_rx_ip_u_intel_lvds_rx_altlvds_rx_ALTLVDS_RX_component"
// synthesis VERILOG_INPUT_VERSION VERILOG_2001
// altera message_off 10463



// Copyright (C) 2025  Altera Corporation. All rights reserved.
//  Your use of Altera Corporation's design tools, logic functions 
//  and other software and tools, and any partner logic 
//  functions, and any output files from any of the foregoing 
//  (including device programming or simulation files), and any 
//  associated documentation or information are expressly subject 
//  to the terms and conditions of the Altera Program License 
//  Subscription Agreement, the Altera Quartus Prime License Agreement,
//  the Altera IP License Agreement, or other applicable license
//  agreement, including, without limitation, that your use is for
//  the sole purpose of programming logic devices manufactured by
//  Altera and sold by Altera or its authorized distributors.  Please
//  refer to the Altera Software License Subscription Agreements 
//  on the Quartus Prime software download page.




//altclkctrl CBX_DECLARE_ALL_CONNECTED_PORTS="OFF" CLOCK_TYPE="Dual-Regional Clock" DEVICE_FAMILY="Cyclone V" inclk outclk
//VERSION_BEGIN 25.1 cbx_altclkbuf 2025:10:22:10:31:27:SC cbx_cycloneii 2025:10:22:10:31:27:SC cbx_lpm_add_sub 2025:10:22:10:31:27:SC cbx_lpm_compare 2025:10:22:10:31:27:SC cbx_lpm_decode 2025:10:22:10:31:27:SC cbx_lpm_mux 2025:10:22:10:31:26:SC cbx_mgl 2025:10:22:10:31:44:SC cbx_nadder 2025:10:22:10:31:27:SC cbx_stratix 2025:10:22:10:31:27:SC cbx_stratixii 2025:10:22:10:31:26:SC cbx_stratixiii 2025:10:22:10:31:27:SC cbx_stratixv 2025:10:22:10:31:26:SC  VERSION_END

//synthesis_resources = cyclonev_clkena 1 
//synopsys translate_off
`timescale 1 ps / 1 ps
//synopsys translate_on
module  mipi_lvds_rx_ip_altclkctrl
	( 
	inclk,
	outclk) /* synthesis synthesis_clearbox=1 */;
	input   [3:0]  inclk;
	output   outclk;
`ifndef ALTERA_RESERVED_QIS
// synopsys translate_off
`endif
	tri0   [3:0]  inclk;
`ifndef ALTERA_RESERVED_QIS
// synopsys translate_on
`endif

	wire  wire_sd7_outclk;
	wire [1:0]  clkselect;
	wire ena;

	cyclonev_clkena   sd7
	( 
	.ena(ena),
	.enaout(),
	.inclk(inclk[0]),
	.outclk(wire_sd7_outclk));
	defparam
		sd7.clock_type = "Dual-Regional Clock",
		sd7.ena_register_mode = "always enabled",
		sd7.lpm_type = "cyclonev_clkena";
	assign
		clkselect = {2{1'b0}},
		ena = 1'b1,
		outclk = wire_sd7_outclk;
endmodule //mipi_lvds_rx_ip_altclkctrl

//synthesis_resources = cyclonev_clkena 1 cyclonev_ir_fifo_userdes 4 generic_pll 3 reg 16 
//synopsys translate_off
`timescale 1 ps / 1 ps
//synopsys translate_on
(* ALTERA_ATTRIBUTE = {"AUTO_SHIFT_REGISTER_RECOGNITION=OFF;REMOVE_DUPLICATE_REGISTERS=OFF;{-to pll_sclk} PLL_COMPENSATION_MODE=LVDS;-name SOURCE_MULTICYCLE 8 -from lvds_rx_deserialiser_rx_out_wire* -to rxreg*;-name SOURCE_MULTICYCLE_HOLD 8 -from lvds_rx_deserialiser_rx_out_wire* -to rxreg*"} *)
module  mipi_lvds_rx_ip_lvds_rx
	( 
	rx_in,
	rx_inclock,
	rx_out,
	rx_outclock) /* synthesis synthesis_clearbox=1 */;
	input   [1:0]  rx_in;
	input   rx_inclock;
	output   [15:0]  rx_out;
	output   rx_outclock;

	wire  wire_rx_outclock_buf_outclk;
	wire  wire_sd1_bslipout;
	wire  [9:0]   wire_sd2_rxout;
	wire  wire_sd3_bslipout;
	wire  [9:0]   wire_sd4_rxout;
	(* ALTERA_ATTRIBUTE = {"PRESERVE_REGISTER=ON"} *)
	reg	[15:0]	rxreg;
	wire  wire_pll_ena_outclk;
	wire  wire_pll_fclk_outclk;
	wire  wire_pll_sclk_fboutclk;
	wire  wire_pll_sclk_locked;
	wire  wire_pll_sclk_outclk;
	wire  [15:0]  lvds_rx_deserialiser_rx_out_wire;
	wire  outclock;
	wire pll_areset;

	mipi_lvds_rx_ip_altclkctrl   rx_outclock_buf
	( 
	.inclk({{3{1'b0}}, wire_pll_sclk_outclk}),
	.outclk(wire_rx_outclock_buf_outclk));
	cyclonev_ir_fifo_userdes   sd1
	( 
	.bslipmax(),
	.bslipout(wire_sd1_bslipout),
	.dinfiforx({{1{1'b0}}, rx_in[0]}),
	.dout(),
	.loaden(wire_pll_ena_outclk),
	.lvdsmodeen(),
	.lvdstxsel(),
	.rxout(),
	.scanout(),
	.txout(),
	.writeclk(wire_pll_fclk_outclk)
	`ifndef FORMAL_VERIFICATION
	// synopsys translate_off
	`endif
	,
	.bslipctl(1'b0),
	.bslipin(1'b0),
	.dynfifomode({3{1'b0}}),
	.readclk(1'b0),
	.readenable(1'b0),
	.regscan(1'b0),
	.regscanovrd(1'b0),
	.rstn(1'b0),
	.scanin(1'b0),
	.tstclk(1'b0),
	.txin({10{1'b0}}),
	.writeenable(1'b0)
	`ifndef FORMAL_VERIFICATION
	// synopsys translate_on
	`endif
	// synopsys translate_off
	,
	.observablefout1(),
	.observablefout2(),
	.observablefout3(),
	.observablefout4(),
	.observableout(),
	.observablewaddrcnt()
	// synopsys translate_on
	);
	defparam
		sd1.a_rb_bslipcfg = 8,
		sd1.a_rb_fifo_mode = "bslip_mode",
		sd1.lpm_type = "cyclonev_ir_fifo_userdes";
	cyclonev_ir_fifo_userdes   sd2
	( 
	.bslipin(wire_sd1_bslipout),
	.bslipmax(),
	.bslipout(),
	.dout(),
	.loaden(wire_pll_ena_outclk),
	.lvdsmodeen(),
	.lvdstxsel(),
	.rxout(wire_sd2_rxout),
	.scanout(),
	.txout(),
	.writeclk(wire_pll_fclk_outclk)
	`ifndef FORMAL_VERIFICATION
	// synopsys translate_off
	`endif
	,
	.bslipctl(1'b0),
	.dinfiforx({2{1'b0}}),
	.dynfifomode({3{1'b0}}),
	.readclk(1'b0),
	.readenable(1'b0),
	.regscan(1'b0),
	.regscanovrd(1'b0),
	.rstn(1'b0),
	.scanin(1'b0),
	.tstclk(1'b0),
	.txin({10{1'b0}}),
	.writeenable(1'b0)
	`ifndef FORMAL_VERIFICATION
	// synopsys translate_on
	`endif
	// synopsys translate_off
	,
	.observablefout1(),
	.observablefout2(),
	.observablefout3(),
	.observablefout4(),
	.observableout(),
	.observablewaddrcnt()
	// synopsys translate_on
	);
	defparam
		sd2.a_rb_data_width = 8,
		sd2.a_rb_fifo_mode = "deserializer_mode",
		sd2.lpm_type = "cyclonev_ir_fifo_userdes";
	cyclonev_ir_fifo_userdes   sd3
	( 
	.bslipmax(),
	.bslipout(wire_sd3_bslipout),
	.dinfiforx({{1{1'b0}}, rx_in[1]}),
	.dout(),
	.loaden(wire_pll_ena_outclk),
	.lvdsmodeen(),
	.lvdstxsel(),
	.rxout(),
	.scanout(),
	.txout(),
	.writeclk(wire_pll_fclk_outclk)
	`ifndef FORMAL_VERIFICATION
	// synopsys translate_off
	`endif
	,
	.bslipctl(1'b0),
	.bslipin(1'b0),
	.dynfifomode({3{1'b0}}),
	.readclk(1'b0),
	.readenable(1'b0),
	.regscan(1'b0),
	.regscanovrd(1'b0),
	.rstn(1'b0),
	.scanin(1'b0),
	.tstclk(1'b0),
	.txin({10{1'b0}}),
	.writeenable(1'b0)
	`ifndef FORMAL_VERIFICATION
	// synopsys translate_on
	`endif
	// synopsys translate_off
	,
	.observablefout1(),
	.observablefout2(),
	.observablefout3(),
	.observablefout4(),
	.observableout(),
	.observablewaddrcnt()
	// synopsys translate_on
	);
	defparam
		sd3.a_rb_bslipcfg = 8,
		sd3.a_rb_fifo_mode = "bslip_mode",
		sd3.lpm_type = "cyclonev_ir_fifo_userdes";
	cyclonev_ir_fifo_userdes   sd4
	( 
	.bslipin(wire_sd3_bslipout),
	.bslipmax(),
	.bslipout(),
	.dout(),
	.loaden(wire_pll_ena_outclk),
	.lvdsmodeen(),
	.lvdstxsel(),
	.rxout(wire_sd4_rxout),
	.scanout(),
	.txout(),
	.writeclk(wire_pll_fclk_outclk)
	`ifndef FORMAL_VERIFICATION
	// synopsys translate_off
	`endif
	,
	.bslipctl(1'b0),
	.dinfiforx({2{1'b0}}),
	.dynfifomode({3{1'b0}}),
	.readclk(1'b0),
	.readenable(1'b0),
	.regscan(1'b0),
	.regscanovrd(1'b0),
	.rstn(1'b0),
	.scanin(1'b0),
	.tstclk(1'b0),
	.txin({10{1'b0}}),
	.writeenable(1'b0)
	`ifndef FORMAL_VERIFICATION
	// synopsys translate_on
	`endif
	// synopsys translate_off
	,
	.observablefout1(),
	.observablefout2(),
	.observablefout3(),
	.observablefout4(),
	.observableout(),
	.observablewaddrcnt()
	// synopsys translate_on
	);
	defparam
		sd4.a_rb_data_width = 8,
		sd4.a_rb_fifo_mode = "deserializer_mode",
		sd4.lpm_type = "cyclonev_ir_fifo_userdes";
	// synopsys translate_off
	initial
		rxreg = 0;
	// synopsys translate_on
	always @ ( posedge outclock)
		  rxreg <= lvds_rx_deserialiser_rx_out_wire;
	generic_pll   pll_ena
	( 
	.fbclk(wire_pll_sclk_fboutclk),
	.fboutclk(),
	.locked(),
	.outclk(wire_pll_ena_outclk),
	.refclk(rx_inclock),
	.rst(pll_areset));
	defparam
		pll_ena.duty_cycle = 13,
		pll_ena.output_clock_frequency = "50.000000 MHz",
		pll_ena.phase_shift = "15000 ps",
		pll_ena.reference_clock_frequency = "200.000000 MHz",
		pll_ena.lpm_type = "generic_pll";
	generic_pll   pll_fclk
	( 
	.fbclk(wire_pll_sclk_fboutclk),
	.fboutclk(),
	.locked(),
	.outclk(wire_pll_fclk_outclk),
	.refclk(rx_inclock),
	.rst(pll_areset));
	defparam
		pll_fclk.output_clock_frequency = "400.000000 MHz",
		pll_fclk.phase_shift = "1250 ps",
		pll_fclk.reference_clock_frequency = "200.000000 MHz",
		pll_fclk.lpm_type = "generic_pll";
	generic_pll   pll_sclk
	( 
	.fbclk(wire_pll_sclk_fboutclk),
	.fboutclk(wire_pll_sclk_fboutclk),
	.locked(wire_pll_sclk_locked),
	.outclk(wire_pll_sclk_outclk),
	.refclk(rx_inclock),
	.rst(pll_areset));
	defparam
		pll_sclk.output_clock_frequency = "50.000000 MHz",
		pll_sclk.phase_shift = "18750 ps",
		pll_sclk.reference_clock_frequency = "200.000000 MHz",
		pll_sclk.lpm_type = "generic_pll";
	assign
		lvds_rx_deserialiser_rx_out_wire = {wire_sd4_rxout[7:0], wire_sd2_rxout[7:0]},
		outclock = wire_rx_outclock_buf_outclk,
		pll_areset = 1'b0,
		rx_out = rxreg,
		rx_outclock = outclock;
endmodule //mipi_lvds_rx_ip_lvds_rx
//VALID FILE
