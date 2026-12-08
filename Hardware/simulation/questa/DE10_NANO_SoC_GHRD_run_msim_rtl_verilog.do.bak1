transcript on
if {[file exists rtl_work]} {
	vdel -lib rtl_work -all
}
vlib rtl_work
vmap work rtl_work

vlog  -work work +incdir+C:/fpga/ardus/ip/edge_detect {C:/fpga/ardus/ip/edge_detect/altera_edge_detector.v}
vlog  -work work +incdir+C:/fpga/ardus/ip/debounce {C:/fpga/ardus/ip/debounce/debounce.v}
vlog  -work work +incdir+C:/fpga/ardus/ip/altsource_probe {C:/fpga/ardus/ip/altsource_probe/hps_reset.v}
vlog  -work work +incdir+C:/fpga/ardus {C:/fpga/ardus/mipi_lvds_rx_ip.v}
vlog  -work work +incdir+C:/fpga/ardus {C:/fpga/ardus/de10_nano_soc_ghrd.v}
vlib soc_system
vmap soc_system soc_system
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis {C:/fpga/ardus/soc_system/synthesis/soc_system.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_reset_controller.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_reset_synchronizer.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_3.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_3_avalon_st_adapter.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_avalon_sc_fifo.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_2.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_1.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_0_avalon_st_adapter.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_0.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_0_avalon_st_adapter_001.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_sysid_qsys.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/async_cdc_fifo_altera.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/axis_frame_packager.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/csi2_packet_parser.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/dphy_lane_aligner.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/ov9281_mipi_axis_top_altera.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_msgdma_0.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/write_master.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/byte_enable_generator.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/ST_to_MM_Adapter.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/write_burst_control.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/dispatcher.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/descriptor_buffers.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/csr_block.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/response_block.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/fifo_with_byteenables.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/read_signal_breakout.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/write_signal_breakout.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_avalon_mm_bridge.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_led_pio.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_hps_0.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_hps_0_hps_io.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/hps_sdram.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_mem_if_hhp_qseq_synth_top.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/hps_sdram_p0_acv_hard_addr_cmd_pads.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/hps_sdram_p0_acv_hard_io_pads.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/hps_sdram_p0_acv_hard_memphy.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/hps_sdram_p0_acv_ldc.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/hps_sdram_p0_altdqdqs.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/hps_sdram_p0_clock_pair_generator.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/hps_sdram_p0_generic_ddio.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_f2sdram_only_master.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_avalon_packets_to_master.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_avalon_st_packets_to_bytes.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_avalon_st_bytes_to_packets.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_avalon_st_jtag_interface.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_jtag_dc_streaming.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_jtag_sld_node.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_jtag_streaming.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_avalon_st_clock_crosser.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_std_synchronizer_nocut.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_avalon_st_idle_remover.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_avalon_st_idle_inserter.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_dipsw_pio.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_button_pio.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/interrupt_latency_counter.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/irq_detector.v}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/state_machine_counter.v}
vlog  -work work +incdir+C:/fpga/ardus/db {C:/fpga/ardus/db/mipi_lvds_rx_ip_lvds_rx.v}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_irq_mapper_002.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_irq_mapper_001.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_irq_mapper.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_3_avalon_st_adapter_error_adapter_0.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_merlin_width_adapter.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_merlin_address_alignment.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_merlin_burst_uncompressor.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_3_rsp_mux.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_merlin_arbitrator.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_3_rsp_demux.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_3_cmd_mux.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_3_cmd_demux.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_3_router_002.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_3_router.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_merlin_slave_agent.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_merlin_master_agent.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_merlin_slave_translator.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_merlin_master_translator.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_2_rsp_mux.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_2_rsp_demux.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_2_cmd_mux.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_2_cmd_demux.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_merlin_traffic_limiter.sv}
vlog  -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_avalon_st_pipeline_base.v}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_2_router_001.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_2_router.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_merlin_axi_slave_ni.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_0_avalon_st_adapter_error_adapter_0.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_1_rsp_mux.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_1_rsp_demux.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_1_cmd_mux.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_1_cmd_demux.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_1_router_002.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_1_router.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_0_avalon_st_adapter_001_error_adapter_0.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_0_rsp_mux.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_0_rsp_demux.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_0_cmd_mux.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_0_cmd_demux.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_merlin_burst_adapter.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_merlin_burst_adapter_13_1.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_0_router_003.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_0_router_002.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_mm_interconnect_0_router.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_merlin_axi_master_ni.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_avalon_jtag_uart.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_avalon_jtag_uart_scfifo_r.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_avalon_jtag_uart_scfifo_w.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altdq_dqs2_acv_connect_to_hard_phy_cyclonev.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_mem_if_dll_cyclonev.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_mem_if_hard_memory_controller_top_cyclonev.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/altera_mem_if_oct_cyclonev.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/hps_sdram_p0.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/hps_sdram_pll.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_hps_0_hps_io_border.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_hps_0_fpga_interfaces.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_f2sdram_only_master_p2b_adapter.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_f2sdram_only_master_b2p_adapter.sv}
vlog -sv -work soc_system +incdir+C:/fpga/ardus/soc_system/synthesis/submodules {C:/fpga/ardus/soc_system/synthesis/submodules/soc_system_f2sdram_only_master_timing_adt.sv}

vlog  -work work +incdir+C:/fpga/ardus/testbench {C:/fpga/ardus/testbench/tb_ov9281_top.v}

vsim -t 1ps -L altera_ver -L lpm_ver -L sgate_ver -L altera_mf_ver -L altera_lnsim_ver -L cyclonev_ver -L cyclonev_hssi_ver -L cyclonev_pcie_hip_ver -L rtl_work -L work -L soc_system -voptargs="+acc"  tb_ov9281_top

add wave *
view structure
view signals
run -all
